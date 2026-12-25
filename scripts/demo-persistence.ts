import assert from 'node:assert/strict'
import { createHmac, randomUUID } from 'node:crypto'
import { readFile, unlink } from 'node:fs/promises'
import { authenticate, challenge } from '../lib/auth'
import { digest, identify, pool, read, tx } from '../lib/db'
import { purchase, quote } from '../lib/orders'

async function verify() {
  const phase = process.env.DEMO_PERSISTENCE_CHECK
  assert.equal(process.env.STORE_MODE, 'neon_demo')
  assert.equal(process.env.PAYMENT_PROVIDER, 'simulator')
  assert.equal(process.env.SHIPPING_PROVIDER, 'simulator')
  assert.ok(phase === 'create' || phase === 'verify')
  const email = 'restart-check@example.test'
  const password = createHmac('sha256', process.env.JOBS_PASSWORD!)
    .update('Demo restart verification account')
    .digest('hex')
  const credentials = { email, password, name: 'Restart Check' }
  const existing = await tx(
    async (db) => (await db.query('select id from login_record($1)', [email])).rows[0],
  )
  if (!existing) {
    assert.equal(phase, 'create')
    await challenge({ email, purpose: 'register' })
    const inbox = '.local/mail/' + digest(email + ':House of Anime verification') + '.txt'
    const code = (await readFile(inbox, 'utf8')).match(/\b[0-9]{8}\b/)?.[0]
    await unlink(inbox)
    assert.ok(code)
    await tx((db) => authenticate(db, '', { ...credentials, code }, true, false))
  }
  const token = await tx((db) => authenticate(db, '', credentials, false, false))
  const actor = await tx(async (db) => (await identify(db, token)).actor)
  assert.ok(actor)
  let orders = (await read(token, 'account')).orders
  if (phase === 'create' && !orders.length) {
    const lines = [{ id: 'itachi', qty: 1 }]
    await tx(async (db) => {
      await identify(db, token)
      const q = await quote(db, { lines })
      await purchase(db, actor, {
        lines,
        expected: q.total,
        request: randomUUID(),
        address: {
          name: credentials.name,
          email,
          phone: '9000000000',
          street: '15 Sample Street',
          city: 'Meerut',
          state: 'Uttar Pradesh',
          pin: '250001',
        },
      })
    })
    orders = (await read(token, 'account')).orders
  }
  assert.equal(orders.length, 1)
  assert.equal(orders[0].gateway, 'simulator')
  assert.equal(orders[0].status, 'Confirmed')
  await tx((db) => db.query('select end_session($1)', [digest(token)]))
  console.log(
    JSON.stringify({ event: 'demo_persistence_check', phase, account: actor, order: orders[0].id }),
  )
}

verify()
  .catch(() => {
    console.error('Demo persistence check failed')
    process.exitCode = 1
  })
  .finally(() => pool.end())
