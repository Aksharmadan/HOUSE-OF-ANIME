import { z } from 'zod'
import type { PoolClient } from 'pg'
import { tx, workerTx, identify, Problem, digest } from './db'
import { required, signed, send } from './transport'
import { queue } from './jobs'
import { reserve, expire, log, locked } from './orders'
import { serviceCheck } from './shiprocket'

export function gateway() {
  const mode = process.env.PAYMENT_PROVIDER || 'simulator'
  if (mode === 'simulator') return mode
  if (
    mode !== 'razorpay_test' ||
    !/^rzp_test_[a-zA-Z0-9]+$/.test(required('RAZORPAY_KEY_ID')) ||
    required('RAZORPAY_KEY_SECRET', 12) === required('RAZORPAY_WEBHOOK_SECRET', 20)
  )
    throw new Problem('Razorpay test mode requires separate test credentials.', 503)
  return 'razorpay_test'
}
function credentials() {
  if (gateway() !== 'razorpay_test') throw new Problem('Razorpay test mode is disabled.', 503)
  return { key: required('RAZORPAY_KEY_ID'), secret: required('RAZORPAY_KEY_SECRET') }
}
async function request(path: string, body?: object, idempotency?: string) {
  const { key, secret } = credentials()
  const headers: Record<string, string> = {
    Authorization: 'Basic ' + Buffer.from(key + ':' + secret).toString('base64'),
  }
  if (idempotency) headers['X-Refund-Idempotency'] = idempotency
  return send('https://api.razorpay.com/v1/' + path, headers, body)
}
const orderRef = z.string().regex(/^order_[A-Za-z0-9]+$/)
const paymentRef = z.string().regex(/^pay_[A-Za-z0-9]+$/)
const refundRef = z.string().regex(/^rfnd_[A-Za-z0-9]+$/)
const providerOrder = z.object({
  id: orderRef,
  amount: z.int(),
  currency: z.literal('INR'),
  receipt: z.string(),
})
const payment = z.object({
  id: paymentRef,
  order_id: orderRef,
  amount: z.int(),
  currency: z.literal('INR'),
  status: z.string(),
  captured: z.boolean(),
  amount_refunded: z.int().default(0),
})
const refund = z.object({
  id: refundRef,
  payment_id: paymentRef,
  amount: z.int(),
  currency: z.literal('INR'),
  status: z.enum(['processed', 'pending', 'failed']),
})
async function own(db: PoolClient, token: string, id: string) {
  const { actor } = await identify(db, token)
  const o = await locked(db, id)
  if (!actor || o.actor !== actor || o.gateway !== 'razorpay_test')
    throw new Problem('Order unavailable.', 404)
  return o
}
export async function prepare(token: string, input: unknown) {
  const { key } = credentials()
  const { request: rid } = z.object({ request: z.uuid() }).parse(input)
  const existing = await tx(async (db) => {
    const { actor } = await identify(db, token)
    if (!actor) throw new Problem('Session expired. Refresh checkout.', 401)
    return (await db.query('select id from orders where actor=$1 and request=$2', [actor, rid]))
      .rowCount
  })
  const service = existing ? undefined : await serviceCheck(input)
  const held = await tx(async (db) => {
    const { actor } = await identify(db, token)
    if (!actor) throw new Problem('Session expired. Refresh checkout.', 401)
    const order = await reserve(db, actor, input, 'razorpay_test', service)
    if (order.gateway !== 'razorpay_test') throw new Problem('Payment method changed.', 409)
    if (order.status !== 'Pending' || order.gateway_order || order.overdue)
      return { order, create: false }
    const claim = await db.query(
      'update orders set gateway_attempted=now() where id=$1 and gateway_attempted is null and expires>now()',
      [order.id],
    )
    if (claim.rowCount) await queue(db, 'recover', order.id, 45)
    return { order, create: !!claim.rowCount }
  })
  const { order } = held
  if (held.create) {
    // Never retry an ambiguous create blindly. The worker searches by receipt.
    try {
      const remote = providerOrder.parse(
        await request('orders', { amount: order.total, currency: 'INR', receipt: order.id }),
      )
      await attach(order.id, remote)
    } catch {
      return { id: order.id, status: 'Pending' }
    }
  }
  if (!held.create && !order.gateway_order && order.status === 'Pending')
    return { id: order.id, status: 'Pending' }
  return resume(token, order.id, key)
}
async function attach(id: string, remote: z.infer<typeof providerOrder>) {
  await workerTx(async (db) => {
    const o = await locked(db, id)
    if (
      o.gateway !== 'razorpay_test' ||
      remote.receipt !== id ||
      remote.amount !== o.total ||
      (o.gateway_order && o.gateway_order !== remote.id)
    )
      throw new Problem('Order verification failed.', 409)
    await db.query('update orders set gateway_order=$2 where id=$1', [id, remote.id])
    await queue(db, 'reconcile', id, 60)
  })
}
export async function resume(token: string, id: string, key = credentials().key) {
  return tx(async (db) => {
    const o = await own(db, token, id)
    if (o.status === 'Pending' && o.overdue) await expire(db, o)
    if (o.status !== 'Pending' || o.overdue)
      return { id, status: o.status === 'Pending' ? 'Expired' : o.status }
    if (!o.gateway_order)
      throw new Problem('Payment is being prepared. Check orders in a minute.', 409)
    return { id, checkout: { key, order_id: o.gateway_order, amount: o.total, currency: 'INR' } }
  })
}
export async function confirm(token: string, input: unknown) {
  const { secret } = credentials()
  const data = z
    .object({
      id: z.uuid(),
      razorpay_order_id: orderRef,
      razorpay_payment_id: paymentRef,
      razorpay_signature: z.string(),
    })
    .parse(input)
  const stored = await tx(async (db) => (await own(db, token, data.id)).gateway_order)
  if (!stored || stored !== data.razorpay_order_id) throw new Problem('Order mismatch.', 409)
  signed(stored + '|' + data.razorpay_payment_id, secret, data.razorpay_signature)
  const p = payment.parse(await request('payments/' + data.razorpay_payment_id))
  if (p.id !== data.razorpay_payment_id || p.order_id !== stored)
    throw new Problem('Payment mismatch.', 409)
  return workerTx((db) => applyCapture(db, p))
}
async function applyCapture(db: PoolClient, p: z.infer<typeof payment>) {
  const {
    rows: [found],
  } = await db.query("select id from orders where gateway_order=$1 and gateway='razorpay_test'", [
    p.order_id,
  ])
  if (!found) throw new Problem('Order not linked.', 409)
  const o = await locked(db, found.id)
  if (p.amount !== o.total || (o.payment_id && p.id !== o.payment_id))
    throw new Problem('Payment mismatch.', 409)
  if (o.payment_id === p.id) return { id: o.id, status: o.payment }
  if (!p.captured || p.status !== 'captured' || p.amount_refunded !== 0)
    return { id: o.id, status: 'Pending' }
  if (o.status === 'Pending' && o.overdue) await expire(db, o)
  const ready = o.status === 'Pending' && !o.overdue
  await db.query('update orders set payment_id=$2,payment=$3 where id=$1', [
    o.id,
    p.id,
    ready ? 'Paid' : 'Review',
  ])
  await db.query("insert into events(id,order_id,kind,amount) values ($1,$2,'capture',$3)", [
    'rzp:capture:' + p.id,
    o.id,
    p.amount,
  ])
  if (ready) await log(db, o.id, 'Confirmed')
  else await queue(db, 'notify-Review', o.id)
  return { id: o.id, status: ready ? 'Paid' : 'Review' }
}
async function applyRefund(db: PoolClient, r: z.infer<typeof refund>) {
  const {
    rows: [o],
  } = await db.query(
    "select * from orders where payment_id=$1 and gateway='razorpay_test' for update",
    [r.payment_id],
  )
  if (
    !o ||
    r.amount !== o.total ||
    (o.refund_id && o.refund_id !== r.id) ||
    !['Cancelled', 'Returned', 'Expired'].includes(o.status)
  )
    throw new Problem('Refund mismatch. Manual review required.', 409)
  if (o.payment === 'Refunded' || (o.payment === 'Refund failed' && r.status === 'pending')) return
  if (!['Refund pending', 'Refund failed'].includes(o.payment))
    throw new Problem('Unexpected refund.', 409)
  const state =
    r.status === 'processed'
      ? 'Refunded'
      : r.status === 'failed'
        ? 'Refund failed'
        : 'Refund pending'
  await db.query('update orders set refund_id=$2,payment=$3 where id=$1', [o.id, r.id, state])
  await db.query(
    'insert into events(id,order_id,kind,amount) values($1,$2,$3,$4) on conflict do nothing',
    ['rzp:' + r.id + ':' + r.status, o.id, state, o.total],
  )
  if (r.status !== 'pending') await queue(db, 'notify-' + state, o.id)
}
export async function webhook(raw: string, signature: string, eventId: string) {
  credentials()
  signed(raw, required('RAZORPAY_WEBHOOK_SECRET', 20), signature)
  const event = z
    .object({ event: z.string(), payload: z.record(z.string(), z.unknown()) })
    .parse(JSON.parse(raw))
  const key = 'rzp:' + digest(eventId || raw)
  return workerTx(async (db) => {
    if (
      !(
        await db.query('insert into deliveries(id,kind) values ($1,$2) on conflict do nothing', [
          key,
          event.event,
        ])
      ).rowCount
    )
      return 'duplicate'
    if (['payment.captured', 'order.paid'].includes(event.event)) {
      const p = z.object({ entity: payment }).parse(event.payload.payment).entity
      if (!p.captured || p.status !== 'captured') throw new Problem('Capture required.', 409)
      await applyCapture(db, p)
    } else if (['refund.processed', 'refund.failed', 'refund.created'].includes(event.event)) {
      await applyRefund(db, z.object({ entity: refund }).parse(event.payload.refund).entity)
    } else return 'ignored'
    return 'accepted'
  })
}
export async function processPayment(kind: string, id: string) {
  const o = await workerTx((db) => locked(db, id))
  if (o.gateway !== 'razorpay_test') throw new Problem('Wrong gateway', 409)
  if (kind === 'recover') {
    if (o.gateway_order || !['Pending', 'Expired'].includes(o.status)) return
    const list = z
      .object({ items: z.array(z.unknown()) })
      .parse(await request('orders?receipt=' + id))
    const matches = list.items
      .map((i) => providerOrder.safeParse(i))
      .flatMap((i) => (i.success && i.data.receipt === id ? [i.data] : []))
    if (matches.length !== 1) throw new Problem('Order requires reconciliation', 409)
    await attach(id, matches[0])
  } else if (kind === 'reconcile') {
    if (o.payment_id) return
    const list = z
      .object({ items: z.array(z.unknown()) })
      .parse(await request('orders/' + orderRef.parse(o.gateway_order) + '/payments'))
    for (const item of list.items) {
      const p = payment.safeParse(item)
      if (
        p.success &&
        p.data.order_id === o.gateway_order &&
        p.data.captured &&
        p.data.status === 'captured'
      ) {
        const result = await workerTx((db) => applyCapture(db, p.data))
        if (result.status !== 'Pending') return
      }
    }
    if (new Date(o.expires).getTime() + 3600000 > Date.now()) return 'waiting'
  } else if (kind === 'refund') {
    if (o.payment !== 'Refund pending') return
    const pid = paymentRef.parse(o.payment_id)
    const result = refund.parse(
      o.refund_id
        ? await request('refunds/' + refundRef.parse(o.refund_id))
        : await request(
            'payments/' + pid + '/refund',
            { amount: o.total, receipt: o.id, speed: 'normal' },
            o.id,
          ),
    )
    if (result.payment_id !== pid) throw new Problem('Refund mismatch.', 409)
    await workerTx((db) => applyRefund(db, result))
    if (result.status === 'pending') return 'waiting'
  } else throw new Problem('Unknown payment job')
}
