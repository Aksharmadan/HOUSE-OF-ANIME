import { inbox } from './mailbox'
import { challenge, claim, reset } from '../lib/auth'
import { TOTP } from 'otpauth'
import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import pg, { type PoolClient } from 'pg'
import sharp from 'sharp'
import { tx, workerTx, pool, identify, local, read } from '../lib/db'
import { authenticate, session } from '../lib/auth'
import { cleanup, purchase, quote, receipt, reserve, transition } from '../lib/orders'
import { simulate, verify } from '../lib/sandbox'
import { edit } from '../lib/admin'
local()
Object.assign(process.env, {
  MAIL_PROVIDER: 'local',
  PAYMENT_PROVIDER: 'simulator',
  SHIPPING_PROVIDER: 'simulator',
})
process.env.DATABASE_URL += '_test'
const url = process.env.DATABASE_URL!
assert.ok(url.endsWith('/hoa_test'))
pool.options.connectionString = url
const root = new pg.Pool({
  user: 'postgres',
  host: '127.0.0.1',
  port: 55473,
  database: 'hoa_test',
  password: process.env.DB_ROOT,
})
after(async () => {
  await pool.end()
  await root.end()
})
const address = {
  name: 'Test Collector',
  phone: '9000000000',
  street: 'Example lane',
  city: 'Meerut',
  state: 'UP',
  email: 'collector@example.test',
  pin: '250001',
}
const person = () => tx((db) => session(db, ''))
async function as<T>(token: string, job: (db: PoolClient, actor: string) => Promise<T>) {
  return tx(async (db) => {
    const { actor } = await identify(db, token)
    assert.ok(actor)
    return job(db, actor)
  })
}
const cart = (id: string, expected = 209900) => ({
  lines: [{ id, qty: 1 }],
  expected,
  request: randomUUID(),
  address,
})
async function fixture(stock = 1) {
  const id = randomUUID()
  await root.query(
    "insert into products(id,name,series,height,price,stock,image,description) values ($1,'Fixture','QA',20,200000,$2,'/art/goku.webp','A test')",
    [id, stock],
  )
  await root.query(
    "insert into movements(product,amount,reason) values ($1,$2,'QA opening stock')",
    [id, stock],
  )
  return id
}
const units = async (id: string) =>
  (await root.query('select stock from products where id=$1', [id])).rows[0].stock
test('runtime is a non-owner role on the isolated database', async () => {
  const {
    rows: [row],
  } = await pool.query('select current_database(),current_user')
  assert.deepEqual(row, { current_database: 'hoa_test', current_user: 'hoa' })
})
test('customer registration, role policy, session rotation and RLS isolate records', async () => {
  const creds = {
    email: randomUUID() + '@example.test',
    name: 'QA',
    password: randomUUID(),
    owner: true,
  }
  await challenge({ email: creds.email, purpose: 'register' })
  const first = await tx((db) =>
    authenticate(db, '', { ...creds, code: inbox(creds.email) }, true, false),
  )
  assert.equal((await read(first, 'account')).user?.owner, false)
  await assert.rejects(
    tx((db) => authenticate(db, '', creds, false, true)),
    /sign-in/,
  )
  const token = await tx((db) => authenticate(db, first, creds, false, false))
  assert.equal((await read(first, 'account')).user, null)
  const id = await fixture(),
    other = await person()
  const { id: order } = await as(token, async (db, actor) => {
    await db.query('insert into shelf values($1,$2)', [actor, id])
    return purchase(db, actor, cart(id))
  })
  assert.equal((await read(token, 'account')).orders.length, 1)
  assert.deepEqual((await read(other, 'account')).orders, [])
  assert.deepEqual((await read(other, 'account')).saved, [])
  await assert.rejects(
    as(other, (db, a) => transition(db, a, false, { id: order, status: 'Cancelled' })),
    /unavailable/,
  )
  await assert.rejects(
    as(token, (db, a) => transition(db, a, false, { id: order, status: 'Packed' })),
    /denied/,
  )
  await assert.rejects(
    as(token, (db) => db.query('update users set owner=true')),
    /permission denied/,
  )
})
test('server pricing, quantities, PIN, coupon expiry and limits', async () => {
  const id = await fixture(),
    c = cart(id)
  const q = await tx((db) => quote(db, { ...c, price: 1, code: 'shelf10' }))
  assert.equal(q.total, 189900)
  for (const input of [
    { ...c, code: 'NO' },
    { ...c, lines: [...c.lines, ...c.lines] },
    { lines: [{ id, qty: -1 }] },
  ])
    await assert.rejects(tx((db) => quote(db, input)))
  await root.query(
    "insert into coupons values ('ENDED',10,0,now()-interval '1 day',1),('EMPTY',10,0,now()+interval '1 day',0) on conflict do nothing",
  )
  for (const code of ['ENDED', 'EMPTY']) await assert.rejects(tx((db) => quote(db, { ...c, code })))
  const t = await person()
  await assert.rejects(
    as(t, (db, a) => purchase(db, a, { ...c, expected: 1 })),
    /Prices/,
  )
  await assert.rejects(
    as(t, (db, a) => purchase(db, a, { ...c, address: { ...address, pin: '123' } })),
  )
  assert.equal(await units(id), 1)
})
test('12 independent customers racing for one unit produce exactly one sale', async () => {
  const id = await fixture()
  const results = await Promise.allSettled(
    Array.from({ length: 12 }, async () =>
      as(await person(), (db, a) => purchase(db, a, cart(id))),
    ),
  )
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1, JSON.stringify(results))
  assert.equal(await units(id), 0)
})
test('same checkout in parallel, event replay, mismatched retries and double refund', async () => {
  const id = await fixture(4),
    t = await person(),
    c = cart(id)
  const ids = await Promise.all(
    Array.from({ length: 6 }, () => as(t, (db, a) => purchase(db, a, c))),
  )
  assert.equal(new Set(ids.map((o) => o.id)).size, 1)
  assert.equal(await units(id), 3)
  await assert.rejects(
    as(t, (db, a) => purchase(db, a, { ...c, expected: 5 })),
    /changed/,
  )
  const o = ids[0].id,
    event = simulate(o, c.expected, 'capture')
  assert.equal(await as(t, (db) => receipt(db, event.body, event.signature)), 'duplicate')
  await Promise.all(
    [0, 1].map(() => as(t, (db, a) => transition(db, a, false, { id: o, status: 'Cancelled' }))),
  )
  assert.equal(await units(id), 4)
  assert.equal((await read(t, 'account')).orders[0].payment, 'Refunded')
  assert.equal(
    (await root.query('select count(*)::int as n from events where order_id=$1', [o])).rows[0].n,
    2,
  )
})
test('forced rollback and expiry release inventory and coupon just once', async () => {
  const t = await person(),
    id = await fixture(),
    c = { ...cart(id, 189900), code: 'SHELF10' }
  const left = async () =>
    (await root.query("select remaining from coupons where code='SHELF10'")).rows[0].remaining
  const before = await left()
  await assert.rejects(
    as(t, async (db, a) => {
      await reserve(db, a, c)
      throw Error('abort')
    }),
    /abort/,
  )
  assert.equal(await units(id), 1)
  assert.equal(await left(), before)
  const o = await as(t, (db, a) => reserve(db, a, c))
  assert.equal(await left(), before - 1)
  assert.throws(() => verify('{}', ''), /Invalid/)
  const invalid = simulate(o.id, 2, 'capture')
  await assert.rejects(
    as(t, (db) => receipt(db, invalid.body, invalid.signature)),
    /mismatch/,
  )
  const early = simulate(o.id, c.expected, 'refund')
  await assert.rejects(
    as(t, (db) => receipt(db, early.body, early.signature)),
    /Refund/,
  )
  await root.query("update orders set expires=now()-interval '1 hour' where id=$1", [o.id])
  await Promise.all([workerTx(cleanup), workerTx(cleanup)])
  assert.equal(await units(id), 1)
  assert.equal(await left(), before)
  const paid = simulate(o.id, c.expected, 'capture')
  await as(t, (db) => receipt(db, paid.body, paid.signature))
  assert.equal((await read(t, 'account')).orders[0].payment, 'Review')
  await as(t, (db, a) => transition(db, a, true, { id: o.id, status: 'Refunded' }))
  assert.equal(await units(id), 1)
})
test('shipment, delivery and returned stock follow ordered transitions', async () => {
  const t = await person(),
    id = await fixture()
  const o = await as(t, (db, a) => purchase(db, a, cart(id)))
  const advance = (status: string) =>
    as(t, (db, a) => transition(db, a, true, { id: o.id, status }))
  await assert.rejects(advance('Delivered'), /state/)
  for (const s of ['Packed', 'Shipped', 'Shipped', 'Delivered', 'Returned']) await advance(s)
  const order = (await read(t, 'account')).orders[0]
  assert.equal(order.history.length, 6)
  assert.equal(order.payment, 'Refunded')
  assert.equal(order.tracking, 'TEST-' + o.id.toUpperCase())
  assert.equal(await units(id), 1)
})
test('raster uploads re-encode, bad input rejected and stale stock detected', async () => {
  const t = await person(),
    p = {
      name: 'QA',
      series: 'Test',
      description: 'Testing stills',
      published: false,
      height: 24,
      stock: 1,
      price: 20000,
    }
  const file = await sharp({ create: { width: 32, height: 32, channels: 3, background: 'red' } })
    .png()
    .toBuffer()
  await assert.rejects(
    as(t, (db, a) => edit(db, a, { ...p, upload: file.toString('base64') })),
    /Owner access/,
  )
  const owner = await ownerScope()
  const save = (extra: object) => as(owner, (db, a) => edit(db, a, { ...p, ...extra }))
  await assert.rejects(save({ upload: Buffer.from('invalid').toString('base64') }), /valid/)
  await assert.rejects(save({ price: -1 }))
  const { id } = await save({ upload: file.toString('base64') })
  await assert.rejects(save({ id, previous: 2 }), /changed/)
  assert.equal(
    (await read(t, 'home')).products.find((i) => i.id === id),
    undefined,
  )
  await fixture()
  await save({ id, previous: 1, revision: 1, published: true })
  for (const viewer of ['', t]) {
    for (const page of ['home', 'shop']) {
      const newest = (await read(viewer, page)).products[0]
      assert.equal(newest.id, id)
      assert.match(newest.image, /^\/media\//)
      assert.equal(newest.sculpt, null)
    }
  }
  await save({ id, previous: 1, revision: 2, published: false })
  assert.ok(!(await read('', 'shop')).products.some((item) => item.id === id))
})
test('concurrent final coupon credit is redeemed once and restocked after cancellation', async () => {
  const code = randomUUID().slice(0, 12).toUpperCase()
  await root.query("insert into coupons values ($1,10,0,now()+interval '1 hour',1)", [code])
  const first = await fixture(),
    second = await fixture(),
    a = await person(),
    b = await person()
  const results = await Promise.allSettled(
    [
      [a, first],
      [b, second],
    ].map(([token, id]) =>
      as(token, (db, actor) => purchase(db, actor, { ...cart(id, 189900), code })),
    ),
  )
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1)
  const winner = results.findIndex((r) => r.status === 'fulfilled')
  const result = results[winner]
  assert.ok(result.status === 'fulfilled')
  await as([a, b][winner], (db, actor) =>
    transition(db, actor, false, { id: result.value.id, status: 'Cancelled' }),
  )
  assert.equal(
    (await root.query('select remaining from coupons where code=$1', [code])).rows[0].remaining,
    1,
  )
})
test('absent or expired session cannot read the saved shelf or order history', async () => {
  const token = await person(),
    id = await fixture()
  await as(token, (db, actor) => purchase(db, actor, cart(id)))
  const { digest } = await import('../lib/db')
  await root.query("update sessions set expires=now()-interval '1 second' where token=$1", [
    digest(token),
  ])
  assert.deepEqual((await read(token, 'account')).orders, [])
  assert.deepEqual((await read('', 'account')).orders, [])
})
test('owner authentication requires the dedicated route and a fresh authenticator code', async () => {
  await root.query('update users set last_factor=null where owner')
  const creds = { email: process.env.OWNER_EMAIL, password: process.env.OWNER_PASSWORD }
  await assert.rejects(
    tx((db) => authenticate(db, '', creds, false, false)),
    /sign-in/,
  )
  await assert.rejects(
    tx((db) => authenticate(db, '', creds, false, true)),
    /sign-in/,
  )
  const code = new TOTP({ secret: process.env.OWNER_TOTP_SECRET! }).generate()
  const owner = await tx((db) => authenticate(db, '', { ...creds, code }, false, true))
  assert.equal((await read(owner, 'admin')).user?.owner, true)
  await assert.rejects(
    tx((db) => authenticate(db, '', { ...creds, code }, false, true)),
    /sign-in/,
  )
})
test('code purpose, single use, guest order recovery and password-reset revocation', async () => {
  const creds = { email: randomUUID() + '@example.test', name: 'Test', password: randomUUID() }
  const t = await person(),
    id = await fixture()
  await as(t, (db, a) =>
    purchase(db, a, { ...cart(id), address: { ...address, email: creds.email } }),
  )
  await challenge({ ...creds, purpose: 'register' })
  const code = inbox(creds.email)
  await assert.rejects(tx((db) => reset(db, { ...creds, code })))
  const member = await tx((db) => authenticate(db, '', { ...creds, code }, true, false))
  assert.equal((await read(member, 'account')).orders.length, 0)
  await assert.rejects(as(member, (db, a) => claim(db, a, creds.email, { code })))
  await challenge({ ...creds, purpose: 'claim' })
  await as(member, (db, a) => claim(db, a, creds.email, { code: inbox(creds.email) }))
  assert.equal((await read(t, 'account')).orders.length, 0)
  assert.equal((await read(member, 'account')).orders.length, 1)
  await challenge({ ...creds, purpose: 'reset' })
  const changed = { ...creds, code: inbox(creds.email), password: randomUUID() }
  await tx((db) => reset(db, changed))
  await assert.rejects(tx((db) => reset(db, changed)))
  assert.equal((await read(member, 'account')).user, null)
  await assert.rejects(tx((db) => authenticate(db, '', creds, false, false)))
  assert.ok(await tx((db) => authenticate(db, '', changed, false, false)))
})

import { gateway, prepare, confirm, webhook, processPayment } from '../lib/razorpay'
import { track, shippingEvent, serviceCheck, shipmentRequest } from '../lib/shiprocket'
import { tick, health } from '../lib/worker'
import { createHmac } from 'node:crypto'
const signature = (value: string, key: string) =>
  createHmac('sha256', key).update(value).digest('hex')
const secret = randomUUID(),
  hook = randomUUID()
function testMode() {
  Object.assign(process.env, {
    PAYMENT_PROVIDER: 'razorpay_test',
    RAZORPAY_KEY_ID: 'rzp_test_Fixture',
    RAZORPAY_KEY_SECRET: secret,
    RAZORPAY_WEBHOOK_SECRET: hook,
  })
}
test('Razorpay test only, one order, callback proof, captured amount, webhook replay and refund worker', async (ctx) => {
  testMode()
  process.env.RAZORPAY_KEY_ID = 'rzp_live_Excluded'
  assert.throws(() => gateway())
  testMode()
  const token = await person(),
    id = await fixture(),
    data = cart(id)
  const suffix = randomUUID().replaceAll('-', '')
  const p = {
    id: 'pay_' + suffix,
    order_id: 'order_' + suffix,
    amount: data.expected,
    currency: 'INR',
    status: 'authorized',
    captured: false,
  }
  const refund = {
    id: 'rfnd_' + suffix,
    payment_id: p.id,
    amount: p.amount,
    currency: 'INR',
    status: 'pending',
  }
  let creates = 0,
    refunds = 0
  ctx.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
    assert.equal(new URL(url).origin, 'https://api.razorpay.com')
    if (url.endsWith('/orders')) {
      creates++
      await new Promise((resolve) => setTimeout(resolve, 35))
      return Response.json({ ...JSON.parse(String(options.body)), id: p.order_id })
    }
    if (url.endsWith('/payments/' + p.id)) return Response.json(p)
    if (url.endsWith('/payments/' + p.id + '/refund')) {
      refunds++
      assert.equal((options.headers as Record<string, string>)['X-Refund-Idempotency'], order.id)
      return Response.json(refund)
    }
    if (url.endsWith('/refunds/' + refund.id))
      return Response.json({ ...refund, status: 'processed' })
    throw Error('unexpected endpoint')
  })
  await Promise.allSettled([prepare(token, data), prepare(token, data)])
  const order = await prepare(token, data)
  assert.equal(creates, 1)
  assert.equal(await units(id), 0)
  assert.equal((await read(token, 'account')).orders[0].payment, 'Pending')
  const proof = {
    id: order.id,
    razorpay_order_id: p.order_id,
    razorpay_payment_id: p.id,
    razorpay_signature: signature(p.order_id + '|' + p.id, secret),
  }
  await assert.rejects(confirm(token, { ...proof, razorpay_signature: 'invalid' }), /signature/)
  await assert.rejects(confirm(await person(), proof), /unavailable/)
  assert.equal((await confirm(token, proof)).status, 'Pending')
  const fake = simulate(order.id, data.expected, 'capture')
  await assert.rejects(
    as(token, (db) => receipt(db, fake.body, fake.signature)),
    /mismatch/,
  )
  p.status = 'captured'
  p.captured = true
  p.amount--
  await assert.rejects(confirm(token, proof), /mismatch/)
  p.amount++
  assert.equal((await confirm(token, proof)).status, 'Paid')
  const raw = JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: p } } })
  await assert.rejects(webhook(raw + ' ', signature(raw, hook), 'first' + suffix), /signature/)
  assert.equal(await webhook(raw, signature(raw, hook), 'first' + suffix), 'accepted')
  assert.equal(await webhook(raw, signature(raw, hook), 'first' + suffix), 'duplicate')
  await as(token, (db, a) => transition(db, a, false, { id: order.id, status: 'Cancelled' }))
  assert.equal((await read(token, 'account')).orders[0].payment, 'Refund pending')
  await Promise.all([tick(100), tick(100)])
  assert.equal(refunds, 1)
  assert.equal((await read(token, 'account')).orders[0].payment, 'Refund pending')
  await root.query("update provider_jobs set due=now() where kind='refund' and order_id=$1", [
    order.id,
  ])
  await tick()
  assert.equal((await read(token, 'account')).orders[0].payment, 'Refunded')
  await webhook(raw, signature(raw, hook), 'second' + suffix)
  assert.equal((await read(token, 'account')).orders[0].payment, 'Refunded')
  assert.equal(refunds, 1)
  assert.equal(await units(id), 1)
})
test('Razorpay lost create response recovers by receipt and late capture goes to review', async (ctx) => {
  testMode()
  const t = await person(),
    data = cart(await fixture())
  const suffix = randomUUID().replaceAll('-', '')
  let receiptId = '',
    calls = 0
  ctx.mock.method(globalThis, 'fetch', async (url: string, opts: RequestInit) => {
    if (url.endsWith('/orders')) {
      calls++
      receiptId = JSON.parse(String(opts.body)).receipt
      throw Error('interrupted')
    }
    assert.equal(new URL(url).searchParams.get('receipt'), receiptId)
    return Response.json({
      items: [
        { id: 'order_' + suffix, receipt: receiptId, currency: 'INR', amount: data.expected },
      ],
    })
  })
  const held = await prepare(t, data)
  assert.deepEqual(held, { id: receiptId, status: 'Pending' })
  assert.deepEqual(await prepare(t, data), held)
  await root.query("update orders set expires=now()-interval '1 minute' where id=$1", [receiptId])
  await workerTx(cleanup)
  assert.equal((await read(t, 'account')).orders[0].status, 'Expired')
  await processPayment('recover', receiptId)
  assert.equal(calls, 1)
  const raw = JSON.stringify({
    event: 'payment.captured',
    payload: {
      payment: {
        entity: {
          id: 'pay_' + suffix,
          order_id: 'order_' + suffix,
          currency: 'INR',
          amount: data.expected,
          status: 'captured',
          captured: true,
        },
      },
    },
  })
  await webhook(raw, signature(raw, hook), 'late-' + randomUUID())
  const o = (await read(t, 'account')).orders[0]
  assert.equal(o.status, 'Expired')
  assert.equal(o.payment, 'Review')
  assert.equal(await units(data.lines[0].id), 1)
  assert.ok((await health()).exceptions >= 1)
})
test('Shiprocket login, one 401 renewal, courier estimate, tracking, webhook and no live mutations', async (ctx) => {
  Object.assign(process.env, {
    SHIPPING_PROVIDER: 'shiprocket_readonly',
    SHIPROCKET_API_EMAIL: 'fixture@example.test',
    SHIPROCKET_API_PASSWORD: randomUUID(),
    SHIPROCKET_PICKUP_PIN: '250001',
    SHIPROCKET_PICKUP_LOCATION: 'Warehouse',
    SHIPROCKET_LENGTH_CM: 40,
    SHIPROCKET_WIDTH_CM: 32,
    SHIPROCKET_HEIGHT_CM: 19,
    SHIPROCKET_WEIGHT_KG: 1.2,
    SHIPROCKET_WEBHOOK_TOKEN: hook,
  })
  const t = await person(),
    data = cart(await fixture())
  let logins = 0,
    requests = 0
  ctx.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
    assert.equal(new URL(url).origin, 'https://apiv2.shiprocket.in')
    if (url.endsWith('/auth/login')) {
      logins++
      return Response.json({ token: randomUUID() })
    }
    assert.equal(options.method, 'GET')
    if (!requests++) return new Response(null, { status: 401 })
    if (url.endsWith('/awb/QA12345'))
      return Response.json({
        tracking_data: {
          shipment_status: 7,
          shipment_track: [{ awb_code: 'QA12345', current_status: 'Delivered' }],
        },
      })
    assert.equal(new URL(url).searchParams.get('delivery_postcode'), data.address.pin)
    return Response.json({
      data: {
        available_courier_companies: [
          {
            courier_company_id: 21,
            courier_name: 'Test Express',
            rate: 65.27,
            estimated_delivery_days: '4',
          },
        ],
      },
    })
  })
  const offer = await serviceCheck(data)
  assert.equal(logins, 2)
  assert.equal(offer?.cost, 6527)
  assert.ok(offer)
  await assert.rejects(serviceCheck({ ...data, lines: [{ id: 'itachi', qty: 2 }] }))
  const q = await tx((db) => quote(db, data, false, offer))
  assert.equal(q.total, 206527)
  const { id } = await as(t, (db, a) => purchase(db, a, { ...data, expected: q.total }, offer))
  await as(t, (db, a) => transition(db, a, true, { id, status: 'Packed' }))
  const o = (await read(t, 'account')).orders[0]
  assert.equal(shipmentRequest('create', o, offer).path, 'orders/create/adhoc')
  for (const op of ['assign', 'label', 'pickup', 'cancel'] as const)
    assert.ok(shipmentRequest(op, o, offer, 100, 200).path)
  assert.equal((await track('QA12345')).status, 7)
  const raw = JSON.stringify({
    awb: 'QA12345',
    shipment_status_id: 7,
    current_status_id: 99,
    stamp: randomUUID(),
  })
  await assert.rejects(shippingEvent(raw, 'bad'))
  assert.equal(await shippingEvent(raw, hook), 'recorded')
  assert.equal(await shippingEvent(raw, hook), 'duplicate')
  assert.equal((await read(t, 'account')).orders[0].status, 'Packed')
})
test('damaged returns stay out of available stock', async () => {
  const t = await person(),
    id = await fixture()
  const o = await as(t, (db, a) => purchase(db, a, cart(id)))
  for (const status of ['Packed', 'Shipped', 'Delivered', 'Returned'])
    await as(t, (db, a) => transition(db, a, true, { id: o.id, status, damaged: true }))
  assert.equal(await units(id), 0)
  assert.ok((await read(t, 'account')).orders[0].quarantine)
})

test('database roles restrict session data, challenges and access outside an active session', async () => {
  const t = await person(),
    id = await fixture()
  const order = await as(t, (db, a) => purchase(db, a, cart(id)))
  for (const [source, query] of [
    [tx, 'select token from sessions'],
    [tx, 'select proof from challenges'],
    [tx, 'select hash from users'],
    [workerTx, 'select hash from users'],
    [workerTx, 'select token from sessions'],
    [tx, 'select * from provider_jobs'],
  ] as const) {
    await assert.rejects(
      source((db) => db.query(query)),
      { code: '42501' },
    )
  }
  const visible = await tx(async (db) => {
    await db.query("set local hoa.worker='on'")
    return db.query('select id from orders where id=$1', [order.id])
  })
  assert.equal(visible.rowCount, 0)
  assert.equal(
    (await workerTx((db) => db.query('select current_user'))).rows[0].current_user,
    'hoa_jobs',
  )
})

test('stock ledger discrepancy is detected without rewriting inventory', async () => {
  const id = await fixture(2)
  const before = (await health()).stock_mismatches
  assert.equal(before, 0)
  await root.query('update products set stock=1 where id=$1', [id])
  assert.equal((await health()).stock_mismatches, before + 1)
  assert.equal(await units(id), 1)
  await root.query('update products set stock=2 where id=$1', [id])
  assert.equal((await health()).stock_mismatches, before)
})

import { loadCollection, updateCollection } from '../lib/collection'
import { notifyDrops } from '../lib/drop-notifications'
import { saveDrop, setInvite, waitlist } from '../lib/drops'
import { prepareAsset, saveExhibit } from '../lib/exhibits'
import { digest } from '../lib/db'
import { readFile } from 'node:fs/promises'

async function collector() {
  const credentials = {
    name: 'Feature QA',
    email: randomUUID() + '@example.test',
    password: randomUUID(),
  }
  await challenge({ email: credentials.email, purpose: 'register' })
  const token = await tx((db) =>
    authenticate(db, '', { ...credentials, code: inbox(credentials.email) }, true, false),
  )
  return { ...credentials, token }
}
async function ownerScope() {
  const {
    rows: [owner],
  } = await root.query('select id from users where owner limit 1')
  return tx((db) => session(db, '', owner.id, true))
}
test('exhibit snapshots keep drafts private, validate product media ownership and publish atomically', async () => {
  const id = await fixture(),
    other = await fixture(),
    owner = await ownerScope()
  await assert.rejects(prepareAsset('glb', Buffer.from('fake GLB')), /binary glTF/)
  await assert.rejects(prepareAsset('usdz', Buffer.from('fake USDZ')), /USDZ/)
  const png = await sharp({ create: { width: 16, height: 16, channels: 3, background: '#634753' } })
    .png()
    .toBuffer()
  const bytes = await prepareAsset('photo', png)
  const asset = await as(
    owner,
    async (db) =>
      (
        await db.query(
          "insert into exhibit_media(product,kind,content) values($1,'photo',$2) returning id",
          [id, bytes],
        )
      ).rows[0].id,
  )
  const exhibit = {
    enabled: true,
    accent: '#ff622e',
    lettering: '',
    hero: asset,
    photos: [],
    frames: [],
    chapters: [],
    hotspots: [],
    measurements: { material: 'Test resin' },
    orbit: [30, 70],
    orientation: [0, 0, 0],
    scale: 1,
    studio: 'neutral',
    ar: false,
    placement: 'floor',
    nativeScaleVerified: false,
  }
  await assert.rejects(
    as(owner, (db) => saveExhibit(db, { product: other, revision: 0, publish: false, exhibit })),
    /another product/,
  )
  await as(owner, (db) => saveExhibit(db, { product: id, revision: 0, publish: false, exhibit }))
  assert.equal((await read('', 'figure', id)).exhibit, undefined)
  assert.equal(
    (await tx((db) => db.query('select id from exhibit_media where id=$1', [asset]))).rowCount,
    0,
  )
  await as(owner, (db) => saveExhibit(db, { product: id, revision: 1, publish: true, exhibit }))
  await as(owner, (db) =>
    saveExhibit(db, {
      product: id,
      revision: 2,
      publish: false,
      exhibit: { ...exhibit, measurements: { material: 'New draft' } },
    }),
  )
  assert.equal((await read('', 'figure', id)).exhibit?.measurements.material, 'Test resin')
  assert.equal(
    (await tx((db) => db.query('select id from exhibit_media where id=$1', [asset]))).rowCount,
    1,
  )
  await assert.rejects(
    as(owner, (db) => saveExhibit(db, { product: id, revision: 2, publish: true, exhibit })),
    /changed/,
  )
  await as(owner, (db) =>
    saveExhibit(db, {
      product: id,
      revision: 3,
      publish: true,
      exhibit: { ...exhibit, enabled: false },
    }),
  )
  assert.equal((await read('', 'figure', id)).exhibit, undefined)
  assert.equal(
    (await tx((db) => db.query('select id from exhibit_media where id=$1', [asset]))).rowCount,
    0,
  )
})
test('collection preserves archived purchases, isolates notes and revokes public links and returned items', async () => {
  const customer = await collector(),
    stranger = await collector(),
    owner = await ownerScope()
  const product = await fixture(3)
  const first = await as(customer.token, (db, a) => purchase(db, a, cart(product)))
  const second = await as(customer.token, (db, a) => purchase(db, a, cart(product)))
  const advance = async (id: string, status: string) =>
    as(owner, (db, a) => transition(db, a, true, { id, status }))
  for (const order of [first, second])
    for (const status of ['Packed', 'Shipped', 'Delivered']) await advance(order.id, status)
  await root.query('update products set published=false where id=$1', [product])
  const older = await as(customer.token, (db, a) => loadCollection(db, a))
  assert.equal(older.figures.length, 1)
  assert.equal(older.figures[0].qty, 2)
  assert.equal(older.figures[0].archived, true)
  await assert.rejects(
    as(stranger.token, (db, a) =>
      updateCollection(db, a, { kind: 'note', product, note: 'other', favorite: true }),
    ),
    /unavailable/,
  )
  await as(customer.token, (db, a) =>
    updateCollection(db, a, { kind: 'note', product, note: 'private-note', favorite: true }),
  )
  const { shareKey } = (await as(customer.token, (db, a) =>
    updateCollection(db, a, { kind: 'share', enable: true }),
  )) as { shareKey: string }
  const shared = (await tx((db) => db.query('select * from shared_shelf($1)', [shareKey]))).rows[0]
  assert.equal(shared.figures.length, 1)
  assert.deepEqual(Object.keys(shared.figures[0]).sort(), ['image', 'name', 'series'])
  assert.ok(!JSON.stringify(shared).includes('private-note'))
  await advance(first.id, 'Returned')
  assert.equal((await as(customer.token, (db, a) => loadCollection(db, a))).figures[0].qty, 1)
  await as(customer.token, (db, a) => updateCollection(db, a, { kind: 'share', enable: false }))
  assert.equal(
    (await tx((db) => db.query('select * from shared_shelf($1)', [shareKey]))).rowCount,
    0,
  )
})
const releaseDate = (milliseconds: number) => new Date(Date.now() + milliseconds).toISOString()
function launch(
  id: string,
  products: { id: string; edition: number; cap: number }[],
  offset: number,
) {
  return {
    id,
    title: 'Test release ' + id,
    story: 'A scheduled release used only for QA.',
    starts: releaseDate(offset),
    state: 'published',
    access: 'invite',
    products,
  }
}
test('drops reject early unauthorised orders, enforce atomic last units and record deduplicated reminders', async () => {
  const owner = await ownerScope(),
    invited = await collector(),
    other = await collector()
  const id = randomUUID(),
    sku = await fixture(3)
  const cfg = {
    ...launch(id, [{ id: sku, edition: 2, cap: 1 }], 3600000),
    early: releaseDate(-60000),
  }
  await as(owner, (db) => saveDrop(db, cfg))
  await as(owner, (db) => setInvite(db, { id, email: invited.email, remove: false }))
  await assert.rejects(
    as(other.token, (db, a) => purchase(db, a, cart(sku))),
    /unavailable/,
  )
  const early = await as(invited.token, (db, a) => purchase(db, a, cart(sku)))
  await assert.rejects(
    as(invited.token, (db, a) => purchase(db, a, cart(sku))),
    /limit/,
  )
  const publicConfig = { ...cfg, starts: releaseDate(-1000), early: undefined }
  await as(owner, (db) => saveDrop(db, publicConfig))
  for (let i = 0; i < 2; i++)
    await as(other.token, (db, a) =>
      waitlist(db, a, { id, join: true, reminders: true, restock: false }),
    )
  assert.equal(
    (await root.query('select count(*)::int as n from drop_waitlist where drop_id=$1', [id]))
      .rows[0].n,
    1,
  )
  assert.equal(await notifyDrops(), 1)
  const mailbox =
    '.local/test-mail/' + digest(other.email + ':Release opened · ' + cfg.title) + '.txt'
  assert.match(await readFile(mailbox, 'utf8'), new RegExp('/drops/' + id))
  assert.equal(await notifyDrops(), 0)
  const third = await collector()
  const attempts = await Promise.allSettled(
    [other, third].map((c) => as(c.token, (db, a) => purchase(db, a, cart(sku)))),
  )
  assert.equal(attempts.filter((x) => x.status === 'fulfilled').length, 1)
  assert.equal(await units(sku), 1)
  assert.equal((await read('', 'drops', id)).drops?.[0].products[0].available, 0)
  await as(owner, (db) =>
    saveDrop(db, { ...publicConfig, starts: releaseDate(-120000), ends: releaseDate(-60000) }),
  )
  assert.equal((await read(other.token, 'figure', sku)).release?.state, 'closed')
  await as(owner, (db) => saveDrop(db, { ...publicConfig, state: 'postponed' }))
  await assert.rejects(
    as(other.token, (db, a) => purchase(db, a, cart(sku))),
    /unavailable/,
  )
  const snapshot = (await root.query('select items from orders where id=$1', [early.id])).rows[0]
    .items[0]
  assert.equal(snapshot.drop, id)
  assert.equal(snapshot.series, 'QA')
})
test('preorders require consent, reserve separate units and block early dispatch', async () => {
  const owner = await ownerScope(),
    customer = await collector(),
    sku = await fixture(0)
  const cfg = {
    ...launch(randomUUID(), [{ id: sku, edition: 1, cap: 1 }], -1000),
    dispatch: releaseDate(86400000),
    terms: 'Full payment. Cancel before dispatch.',
  }
  await as(owner, (db) => saveDrop(db, cfg))
  await assert.rejects(
    as(customer.token, (db, a) => purchase(db, a, cart(sku))),
    /accept the preorder terms/i,
  )
  const order = await as(customer.token, (db, a) =>
    purchase(db, a, { ...cart(sku), acceptPreorder: true }),
  )
  assert.equal(await units(sku), 0)
  await as(owner, (db, a) => transition(db, a, true, { id: order.id, status: 'Packed' }))
  await assert.rejects(
    as(owner, (db, a) => transition(db, a, true, { id: order.id, status: 'Shipped' })),
    /dispatch date/,
  )
  await as(customer.token, (db, a) =>
    transition(db, a, false, { id: order.id, status: 'Cancelled' }),
  )
  assert.equal(await units(sku), 0)
  await as(customer.token, (db, a) => purchase(db, a, { ...cart(sku), acceptPreorder: true }))
})

import { countView, insights } from '../lib/insights'
test('owner analytics deduplicate concurrent views, distinguish paid orders from units, and remove cancellations', async () => {
  const id = await fixture(5),
    owner = await ownerScope(),
    buyer = await person(),
    ticket = randomUUID()
  await Promise.all(Array.from({ length: 6 }, () => tx((db) => countView(db, { id, ticket }))))
  await as(owner, (db) => countView(db, { id, ticket: randomUUID() }))
  await as(buyer, (db) => countView(db, { id, ticket: randomUUID() }))
  assert.equal((await as(buyer, (db) => db.query('select * from figure_views'))).rowCount, 0)
  await assert.rejects(
    as(buyer, (db) => insights(db, 7)),
    /Owner access/,
  )
  const order = await as(buyer, (db, a) =>
    purchase(db, a, { ...cart(id, 400000), lines: [{ id, qty: 2 }] }),
  )
  const report = async (days: number) =>
    (await as(owner, (db) => insights(db, days))).rows.find((r: { id: string }) => r.id === id)
  assert.deepEqual(await report(7), { id, views: 2, orders: 1, units: 2 })
  const range = await as(owner, (db) => insights(db, 7))
  assert.equal(range.trend.length, 7)
  assert.equal(
    range.trend.reduce((sum: number, r: { orders: number }) => sum + r.orders, 0),
    range.total,
  )
  const today = range.trend.at(-1)
  assert.equal(today.views, 2)
  await as(owner, (db, a) => transition(db, a, true, { id: order.id, status: 'Cancelled' }))
  assert.deepEqual(await report(0), { id, views: 2, orders: 0, units: 0 })
  const all = await as(owner, (db) => insights(db, 0))
  assert.equal(all.trend.length, 90)
  assert.equal(all.trend.at(-1).units, today.units - 2)
  assert.equal(all.trend.at(-1).orders, today.orders - 1)
  await root.query('update figure_views set day=day-10 where product=$1', [id])
  assert.equal((await report(7)).views, 0)
  assert.equal((await report(30)).views, 2)
})
test('owner image uploads enqueue private 3D jobs and a replacement invalidates approved geometry', async () => {
  const owner = await ownerScope()
  const upload = (
    await sharp({ create: { width: 100, height: 100, channels: 3, background: '#bb3634' } })
      .png()
      .toBuffer()
  ).toString('base64')
  const payload = {
    name: 'Studio fixture',
    series: 'Test',
    stock: 7,
    price: 200000,
    height: 25,
    published: true,
    description: 'A test fixture',
    upload,
  }
  const { id } = await as(owner, (db, a) => edit(db, a, payload))
  const status = async () =>
    (
      await as(owner, (db) =>
        db.query('select id,state from reconstructions where product=$1', [id]),
      )
    ).rows[0]
  const before = await status()
  assert.equal(before.state, 'queued')
  const publicSculpt = async () =>
    (await read('', 'shop')).products.find((p) => p.id === id)?.sculpt
  assert.equal(await publicSculpt(), null)
  await workerTx((db) =>
    db.query("update reconstructions set state='review', content=$1 where product=$2", [
      Buffer.from('fixture'),
      id,
    ]),
  )
  assert.equal(await publicSculpt(), null)
  await as(owner, (db) =>
    db.query("update reconstructions set state='published' where product=$1", [id]),
  )
  assert.equal(await publicSculpt(), before.id)
  await as(owner, (db, a) => edit(db, a, { ...payload, id, revision: 1, previous: 7 }))
  assert.notEqual((await status()).id, before.id)
  assert.equal(await publicSculpt(), null)
})

test('hosted simulator password login is opt-in and limited to its configured owner', async () => {
  const { execFileSync } = await import('node:child_process')
  const { hashPassword } = await import('../lib/auth')
  const { simpleOwnerLogin } = await import('../lib/db')
  const email = randomUUID() + '@example.test'
  const password = randomUUID()
  const hash = await hashPassword(password)
  const demo = {
    HOSTED_DEMO: '1',
    OWNER_EMAIL: email,
    DEMO_OWNER_PASSWORD_ONLY: '1',
    OWNER_TOTP_SECRET: '',
    PAYMENT_PROVIDER: 'simulator',
    SHIPPING_PROVIDER: 'simulator',
    STORE_MODE: 'local',
  }
  const previous = { ...process.env }
  try {
    Object.assign(process.env, demo)
    const seed = (value: string) =>
      execFileSync(process.execPath, ['scripts/seed.mjs'], {
        env: { ...process.env, DATABASE_URL: url, DEMO_OWNER_PASSWORD_HASH: value },
        stdio: 'pipe',
      })
    assert.throws(() => seed(''))
    seed(hash)
    const login = (address = email, secret = password, admin = true) =>
      tx((db) => authenticate(db, '', { email: address, password: secret }, false, admin))
    assert.equal((await read('', 'admin')).simpleOwnerLogin, true)
    await assert.rejects(login(email, randomUUID()), /sign-in/)
    await assert.rejects(login(email, password, false), /sign-in/)
    const customer = randomUUID() + '@example.test'
    await root.query("insert into users(name,email,hash) values('Collector',$1,$2)", [
      customer,
      hash,
    ])
    await assert.rejects(login(customer), /sign-in/)
    const first = await login()
    assert.equal((await read(first, 'admin')).user?.owner, true)
    const second = await login()
    assert.equal((await read(first, 'admin')).user, null)
    assert.equal((await read(second, 'admin')).user?.owner, true)
    process.env.OWNER_EMAIL = customer
    await assert.rejects(login(), /sign-in/)
    process.env.STORE_MODE = 'neon_demo'
    assert.equal(simpleOwnerLogin(), true)
    process.env.PAYMENT_PROVIDER = 'razorpay_test'
    assert.equal(simpleOwnerLogin(), false)
    process.env.PAYMENT_PROVIDER = 'simulator'
    delete process.env.DEMO_OWNER_PASSWORD_ONLY
    assert.equal(simpleOwnerLogin(), false)
  } finally {
    for (const key of Object.keys(demo)) {
      if (previous[key] === undefined) delete process.env[key]
      else process.env[key] = previous[key]
    }
  }
})

test('hosted owner survives re-seeding, prevents MFA replay and revokes sessions on rotation', async () => {
  const { execFileSync } = await import('node:child_process')
  const { hashPassword } = await import('../lib/auth')
  const email = randomUUID() + '@example.test'
  const password = randomUUID()
  const hash = await hashPassword(password)
  const seed = (value: string, account = email) =>
    execFileSync(process.execPath, ['scripts/seed.mjs'], {
      env: {
        ...process.env,
        DATABASE_URL: url,
        HOSTED_DEMO: '1',
        OWNER_EMAIL: account,
        DEMO_OWNER_PASSWORD_HASH: value,
        OWNER_PASSWORD: '',
        LOCAL_OWNER_PASSWORD_ONLY: '1',
      },
      stdio: 'pipe',
    })
  assert.throws(() => seed('bad-hash'))
  seed(hash)
  const code = new TOTP({ secret: process.env.OWNER_TOTP_SECRET! }).generate()
  const login = () => tx((db) => authenticate(db, '', { email, password, code }, false, true))
  const token = await login()
  seed(hash)
  assert.equal((await read(token, 'admin')).user?.owner, true)
  await assert.rejects(login(), /sign-in/)
  seed(await hashPassword(randomUUID()))
  assert.equal((await read(token, 'admin')).user, null)
  const customer = randomUUID() + '@example.test'
  await root.query("insert into users(name,email,hash) values('Collector',$1,$2)", [customer, hash])
  assert.throws(() => seed(hash, customer))
  assert.equal(
    (await root.query('select owner from users where email=$1', [customer])).rows[0].owner,
    false,
  )
})
