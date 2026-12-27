import { releaseRule } from './drops'
import { queue } from './jobs'
import type { Service } from './shiprocket'
import { z } from 'zod'
import type { PoolClient } from 'pg'
import { digest, Problem } from './db'
import type { Item, Quote, Order } from './types'
import { verify, simulate, dispatch } from './sandbox'
const line = z.object({ id: z.string().regex(/^[a-z0-9-]{1,64}$/), qty: z.int().min(1).max(10) })
const bag = z.object({
  lines: z.array(line).min(1).max(40),
  code: z.string().trim().toUpperCase().max(30).default(''),
})
export const address = z.object({
  name: z.string().trim().min(2).max(90),
  email: z.email().max(200),
  phone: z.string().regex(/^[6-9]\d{9}$/),
  street: z.string().trim().min(5).max(200),
  city: z.string().trim().min(2).max(80),
  state: z.string().trim().min(2).max(80),
  pin: z.string().regex(/^[1-9]\d{5}$/),
})
const checkout = bag.extend({
  address,
  request: z.uuid(),
  expected: z.int().positive(),
  acceptPreorder: z.literal(true).optional(),
})
export async function quote(
  db: PoolClient,
  input: unknown,
  reserve = false,
  service?: Service,
): Promise<Quote> {
  const { lines, code } = bag.parse(input)
  if (new Set(lines.map((l) => l.id)).size !== lines.length) throw new Problem('Refresh your bag.')
  const { rows } = await db.query(
    'select id,name,stock,price,image,series from products where published and id=any($1) order by id' +
      (reserve ? ' for update' : ''),
    [lines.map((l) => l.id)],
  )
  if (rows.length !== lines.length)
    throw new Problem('A figure is no longer available. Refresh your bag.', 409)
  const items: Item[] = []
  for (const { stock, ...p } of rows) {
    const qty = lines.find((l) => l.id === p.id)!.qty
    const release = await releaseRule(db, p.id)
    if (release && !release.authorized) {
      throw new Problem(
        release.member
          ? 'This release is unavailable for checkout right now.'
          : 'Sign in to purchase a Collector Drop.',
        409,
      )
    }
    if (
      release &&
      (release.mine + qty > release.customer_limit || release.used + qty > release.edition)
    )
      throw new Problem('The release allocation or collector purchase limit was reached.', 409)
    if (!release?.dispatch && stock < qty)
      throw new Problem(p.name + ' has only ' + stock + ' left. Update your bag.', 409)
    items.push({
      ...p,
      qty,
      ...(release && { drop: release.drop_id }),
      ...(release?.dispatch && {
        preorder: { dispatch: release.dispatch.toISOString(), terms: release.terms },
      }),
    })
  }
  const subtotal = items.reduce((s, i) => s + i.price * i.qty, 0)
  let discount = 0
  if (code) {
    const {
      rows: [c],
    } = await db.query(
      'select percent,minimum from coupons where code=$1 and expires>now() and remaining>0' +
        (reserve ? ' for update' : ''),
      [code],
    )
    if (!c || subtotal < c.minimum)
      throw new Problem('This code is invalid, expired or ineligible for your bag.')
    discount = Math.floor((subtotal * c.percent) / 100)
  }
  const shipping = service?.cost ?? (subtotal >= 300000 ? 0 : 9900)
  const total = subtotal - discount + shipping
  if (total > 100000000 || total <= 0) throw new Problem('Please contact us about this order size.')
  return {
    items,
    subtotal,
    discount,
    shipping,
    total,
    coupon: code || null,
    ...(items.some((i) => i.preorder) && { requiresPreorderConsent: true }),
  }
}
async function stock(db: PoolClient, o: Order, direction: 1 | -1, reason: string) {
  for (const p of o.items) {
    if (p.preorder) continue
    const delta = direction * p.qty
    await db.query('update products set stock=stock+$1 where id=$2', [delta, p.id])
    await db.query('insert into movements(product,amount,reason,reference) values ($1,$2,$3,$4)', [
      p.id,
      delta,
      reason,
      o.id,
    ])
  }
  if (o.coupon)
    await db.query('update coupons set remaining=remaining+$1 where code=$2', [direction, o.coupon])
}
export async function log(db: PoolClient, id: string, status: string) {
  if (status !== 'Pending') await queue(db, 'notify-' + status, id)
  await db.query(
    "update orders set status=$1,history=history||jsonb_build_array(jsonb_build_object('status',$1::text,'time',clock_timestamp())) where id=$2",
    [status, id],
  )
}
export async function reserve(
  db: PoolClient,
  actor: string,
  input: unknown,
  gateway = 'simulator',
  service?: Service,
) {
  const data = checkout.parse(input)
  const hash = digest(JSON.stringify(data))
  await db.query('select pg_advisory_xact_lock(hashtextextended($1,0))', [actor + data.request])
  const {
    rows: [old],
  } = await db.query('select * from orders where actor=$1 and request=$2', [actor, data.request])
  if (old) {
    if (old.fingerprint !== hash)
      throw new Problem('Checkout changed. Check your orders before retrying.', 409)
    return old
  }
  if (service && service.pin !== data.address.pin) throw new Problem('Shipping PIN changed.', 409)
  const q = await quote(db, data, true, service)
  if (q.requiresPreorderConsent && !data.acceptPreorder)
    throw new Problem('Review and accept the preorder terms.')
  if (data.expected !== q.total)
    throw new Problem('Prices have changed. Refresh to review your total.', 409)
  const {
    rows: [o],
  } = await db.query(
    'insert into orders(actor,request,fingerprint,address,items,subtotal,discount,shipping,total,coupon,gateway,carrier,carrier_quote) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) returning *',
    [
      actor,
      data.request,
      hash,
      data.address,
      JSON.stringify(q.items),
      q.subtotal,
      q.discount,
      q.shipping,
      q.total,
      q.coupon,
      gateway,
      service ? 'shiprocket_readonly' : 'simulator',
      service || null,
    ],
  )
  for (const i of q.items)
    if (i.drop)
      await db.query(
        'insert into drop_allocations(order_id,product,drop_id,qty) values($1,$2,$3,$4)',
        [o.id, i.id, i.drop, i.qty],
      )
  await stock(db, o, -1, 'Reserved')
  await log(db, o.id, 'Pending')
  return o
}
export async function locked(db: PoolClient, id: string) {
  const {
    rows: [o],
  } = await db.query(
    'select *,expires<=clock_timestamp() as overdue from orders where id=$1 for update',
    [id],
  )
  if (!o) throw new Problem('Order unavailable', 404)
  return o
}
export async function expire(db: PoolClient, o: Order) {
  await stock(db, o, 1, 'Expired')
  await db.query("update orders set payment='Voided' where id=$1", [o.id])
  await log(db, o.id, 'Expired')
}
export async function cleanup(db: PoolClient) {
  const expired = await db.query(
    "select * from orders where status='Pending' and expires<=now() order by expires for update skip locked limit 50",
  )
  for (const o of expired.rows) await expire(db, o)
  await db.query('delete from challenges where expires<=now()')
  await db.query('delete from sessions where expires<=now()')
  await db.query('delete from rate_limits where until_at<=now()')
  return expired.rowCount
}
export async function receipt(db: PoolClient, body: string, signature: string) {
  const { id, amount, payment, kind } = verify(body, signature)
  const o = await locked(db, id)
  if (o.gateway !== 'simulator' || amount !== o.total || payment !== 'test_' + id)
    throw new Problem('Payment mismatch', 409)
  const key = kind + ':' + payment
  if ((await db.query('select id from events where id=$1', [key])).rowCount) return 'duplicate'
  if (kind === 'capture') {
    if (o.status === 'Pending' && o.overdue) await expire(db, o)
    if (o.status !== 'Pending' || o.overdue) {
      await db.query("update orders set payment='Review',payment_id=$1 where id=$2", [payment, id])
    } else {
      await db.query("update orders set payment='Paid',payment_id=$1 where id=$2", [payment, id])
      await log(db, id, 'Confirmed')
    }
  } else {
    if (
      !['Paid', 'Review'].includes(o.payment) ||
      o.payment_id !== payment ||
      !['Cancelled', 'Returned', 'Expired'].includes(o.status)
    )
      throw new Problem('Refund requires a cancelled or returned payment.', 409)
    await db.query("update orders set payment='Refunded' where id=$1", [id])
  }
  await db.query('insert into events(id,order_id,kind,amount) values ($1,$2,$3,$4)', [
    key,
    id,
    kind,
    amount,
  ])
  return 'accepted'
}
export async function purchase(db: PoolClient, actor: string, input: unknown, service?: Service) {
  const order = await reserve(db, actor, input, 'simulator', service)
  if (order.gateway !== 'simulator') throw new Problem('Payment method changed.', 409)
  if (order.status === 'Pending') {
    const event = simulate(order.id, order.total, 'capture')
    await receipt(db, event.body, event.signature)
  }
  return { id: order.id }
}
const states: Record<string, string[]> = {
  Confirmed: ['Packed', 'Cancelled'],
  Packed: ['Shipped', 'Cancelled'],
  Shipped: ['Delivered'],
  Delivered: ['Returned'],
}
async function refundPayment(db: PoolClient, o: Order) {
  if (o.gateway === 'razorpay_test') {
    await db.query("update orders set payment='Refund pending' where id=$1", [o.id])
    await queue(db, 'refund', o.id)
  } else {
    const refund = simulate(o.id, o.total, 'refund')
    await receipt(db, refund.body, refund.signature)
  }
}
export async function requestReturn(db: PoolClient, actor: string, id: string) {
  const o = await locked(db, z.uuid().parse(id))
  if (o.actor !== actor || o.status !== 'Delivered')
    throw new Problem('This order cannot be returned.', 409)
  await db.query(
    'update orders set return_requested=coalesce(return_requested,now()) where id=$1',
    [id],
  )
  await queue(db, 'notify-Return request', id)
  return {}
}
export async function transition(db: PoolClient, actor: string, owner: boolean, input: unknown) {
  const { id, status } = z
    .object({
      id: z.uuid(),
      status: z.enum(['Packed', 'Shipped', 'Delivered', 'Cancelled', 'Returned', 'Refunded']),
    })
    .parse(input)
  const o = await locked(db, id)
  if (!owner && (o.actor !== actor || status !== 'Cancelled'))
    throw new Problem('Permission denied', 403)
  if (o.status === status || (status === 'Refunded' && o.payment === 'Refunded')) return {}
  if (status === 'Refunded' && o.payment === 'Review') {
    await refundPayment(db, o)
  } else {
    if (!states[o.status]?.includes(status) || o.payment !== 'Paid')
      throw new Problem('Order state changed. Refresh and try again.', 409)
    if (
      status === 'Shipped' &&
      o.items.some((i: Item) => i.preorder && Date.parse(i.preorder.dispatch) > Date.now())
    )
      throw new Problem('The preorder dispatch date has not arrived.', 409)
    if (status === 'Shipped')
      await db.query('update orders set tracking=$1 where id=$2', [dispatch(id, o.address.pin), id])
    await log(db, id, status)
    if (status === 'Cancelled' || status === 'Returned') {
      if (
        status === 'Returned' &&
        z.object({ damaged: z.boolean().optional() }).parse(input).damaged
      ) {
        await db.query('update orders set quarantine=true where id=$1', [id])
        for (const i of o.items)
          await db.query(
            "insert into movements(product,amount,reason,reference) values($1,0,'Return quarantined',$2)",
            [i.id, o.id],
          )
      } else await stock(db, o, 1, status)
      await refundPayment(db, o)
    }
  }
  await db.query('insert into audit(actor,action,reference) values ($1,$2,$3)', [actor, status, id])
  return {}
}
