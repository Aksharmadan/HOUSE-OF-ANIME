import { z } from 'zod'
import { TOTP } from 'otpauth'
import type { PoolClient } from 'pg'
import {
  createHmac,
  randomBytes,
  randomInt,
  randomUUID,
  scrypt,
  timingSafeEqual,
} from 'node:crypto'
import { Problem, digest, tx, simpleOwnerLogin } from './db'
import { required } from './transport'
import { mail } from './mail'
const email = z.email().max(200).toLowerCase()
const credentials = z.object({
  email,
  password: z.string().min(12).max(128),
  name: z.string().trim().min(2).max(90).optional(),
  code: z.string().max(8).optional(),
})
const purpose = z.enum(['register', 'reset', 'claim'])
const derive = (password: string, salt: string, modern = true) =>
  new Promise<Buffer>((resolve, reject) =>
    scrypt(
      password,
      salt,
      64,
      modern ? { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 } : {},
      (err, value) => (err ? reject(err) : resolve(value)),
    ),
  )
export async function hashPassword(password: string) {
  const salt = randomBytes(16).toString('hex')
  return 's2.' + salt + '.' + (await derive(password, salt)).toString('hex')
}
export async function limit(key: string, max: number) {
  const count = await tx(
    async (db) =>
      (
        await db.query(
          "insert into rate_limits values ($1,1,now()+interval '5 minutes') on conflict(key) do update set count=case when rate_limits.until_at<=now() then 1 else rate_limits.count+1 end, until_at=case when rate_limits.until_at<=now() then excluded.until_at else rate_limits.until_at end returning count",
          [digest(key)],
        )
      ).rows[0].count,
  )
  if (count > max) throw new Problem('Please wait five minutes before retrying.', 429)
}
function proof(target: string, action: string, code: string) {
  return createHmac('sha256', required('SANDBOX_SECRET', 32))
    .update(JSON.stringify(['challenge', target, action, code]))
    .digest('hex')
}
export async function challenge(input: unknown) {
  const { email: to, purpose: action } = z.object({ email, purpose }).parse(input)
  const code = String(randomInt(10000000, 100000000))
  await tx((db) =>
    db.query('select issue_challenge($1,$2,$3)', [to, action, proof(to, action, code)]),
  )
  await mail(
    to,
    'House of Anime verification',
    'Your ' + action + ' code is ' + code + '. It expires in 10 minutes. Do not share it.',
    randomUUID(),
  )
}
const invalidCode = () => new Problem('Request a new code or check the one you entered.', 401)
export async function session(db: PoolClient, old: string, member?: string, strong = false) {
  const raw = randomBytes(32).toString('hex')
  await db.query('select end_session($1)', [digest(old)])
  await db.query(
    "insert into sessions(token,actor,member,expires,strong) values ($1,$2,$3,now()+case when $4 then interval '2 hours' else interval '12 hours' end,$4)",
    [digest(raw), member ?? randomUUID(), member ?? null, strong],
  )
  return raw
}
export async function authenticate(
  db: PoolClient,
  raw: string,
  input: unknown,
  register: boolean,
  owner: boolean,
) {
  const data = credentials.parse(input)
  let id: string
  if (register) {
    if (!data.name || owner) throw new Problem('Enter your name.')
    if (
      !(
        await db.query('select consume_registration($1,$2) as valid', [
          data.email,
          proof(data.email, 'register', data.code || ''),
        ])
      ).rows[0].valid
    )
      throw invalidCode()
    const {
      rows: [created],
    } = await db.query(
      'insert into users(name,email,hash) values($1,$2,$3) on conflict do nothing returning id',
      [data.name, data.email, await hashPassword(data.password)],
    )
    if (!created) throw new Problem('Could not register. Try signing in instead.')
    id = created.id
    await db.query('update users set verified_at=now() where id=$1', [id])
  } else {
    const {
      rows: [result],
    } = await db.query('select * from login_record($1)', [data.email])
    const parts = (result?.hash ?? 's2.unknown.' + '0'.repeat(128)).split('.')
    const modern = parts.length === 3
    const candidate = await derive(data.password, parts.at(-2)!, modern)
    const denied = new Problem('Check your sign-in details.', 401)
    if (
      !timingSafeEqual(candidate, Buffer.from(parts.at(-1)!, 'hex')) ||
      !result ||
      owner !== result.owner
    )
      throw denied
    id = result.id
    if (result.owner && simpleOwnerLogin()) {
      if (process.env.HOSTED_DEMO === '1') {
        if (data.email !== process.env.OWNER_EMAIL) throw denied
        await db.query('select end_owner_sessions($1)', [id])
      }
      await db.query("insert into audit(actor,action) values ($1,'Demo owner password login')", [id])
    } else if (result.owner) {
      const token = data.code || ''
      const now = Date.now()
      const totp = new TOTP({ secret: required('OWNER_TOTP_SECRET', 32), period: 30, digits: 6 })
      const delta = totp.validate({ token, timestamp: now, window: 1 })
      if (delta === null) throw denied
      const step = Math.floor(now / 30000) + delta
      if (!(await db.query('select rotate_owner($1,$2) as ok', [id, step])).rows[0].ok) throw denied
      await db.query("insert into audit(actor,action) values ($1,'Owner MFA login')", [id])
    } else if (!result.verified_at)
      throw new Problem('Verify your existing account using Reset password.', 401)
  }
  return session(db, raw, id, owner)
}
export async function reset(db: PoolClient, input: unknown) {
  const data = credentials.parse(input)

  const hash = await hashPassword(data.password)
  if (
    !(
      await db.query('select reset_customer($1,$2,$3) as ok', [
        data.email,
        hash,
        proof(data.email, 'reset', data.code || ''),
      ])
    ).rows[0].ok
  )
    throw invalidCode()
}
export async function claim(db: PoolClient, actor: string, to: string, input: unknown) {
  const { code } = z.object({ code: z.string().length(8) }).parse(input)
  const count = (
    await db.query('select claim_guest_orders($1) as total', [proof(to, 'claim', code)])
  ).rows[0].total
  if (count < 0) throw invalidCode()
  await db.query(
    "insert into audit(actor,action,reference) values ($1,'Claim guest purchases',$2)",
    [actor, String(count)],
  )
  return { count }
}
