import { Pool, type PoolClient } from 'pg'
import { createHash } from 'node:crypto'
import type { Data, User, Product } from './types'
export class Problem extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message)
  }
}
const scope = globalThis as typeof globalThis & { hoaPool?: Pool; jobsPool?: Pool }
export const pool = (scope.hoaPool ??= new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 10,
  connectionTimeoutMillis: process.env.STORE_MODE === 'neon_demo' ? 12000 : 3000,
  statement_timeout: 8000,
}))
export function local() {
  if (
    process.env.STORE_MODE === 'neon_demo' &&
    process.env.HOSTED_DEMO === '1' &&
    process.env.PAYMENT_PROVIDER === 'simulator' &&
    process.env.SHIPPING_PROVIDER === 'simulator' &&
    process.env.MAIL_PROVIDER === 'local'
  )
    return

  if (
    process.env.STORE_MODE !== 'local' ||
    !/^postgres:\/\/hoa:\w+@127\.0\.0\.1:55473\/hoa(_test)?$/.test(process.env.DATABASE_URL || '')
  )
    throw new Problem('Store is offline', 503)
}
export const digest = (t: string) => createHash('sha256').update(t).digest('hex')
export async function tx<T>(job: (db: PoolClient) => Promise<T>) {
  return transaction(pool, job)
}
export async function workerTx<T>(job: (db: PoolClient) => Promise<T>) {
  local()
  const password = process.env.JOBS_PASSWORD
  if (!password || !/^\w{64}$/.test(password)) throw new Problem('Worker unavailable', 503)
  const jobs = (scope.jobsPool ??= new Pool({
    ...(process.env.STORE_MODE === 'neon_demo'
      ? { connectionString: process.env.JOBS_DATABASE_URL }
      : {
          host: '127.0.0.1',
          port: 55473,
          user: 'hoa_jobs',
          database: new URL(process.env.DATABASE_URL!).pathname.slice(1),
          password,
        }),
    max: 4,
    connectionTimeoutMillis: process.env.STORE_MODE === 'neon_demo' ? 12000 : 3000,
    statement_timeout: 8000,
    allowExitOnIdle: true,
  }))
  return transaction(jobs, job)
}
async function transaction<T>(source: Pool, job: (db: PoolClient) => Promise<T>) {
  local()
  const db = await source.connect()
  try {
    await db.query('BEGIN')
    const result = await job(db)
    await db.query('COMMIT')
    return result
  } catch (e) {
    await db.query('ROLLBACK')
    throw e
  } finally {
    db.release()
  }
}
export async function identify(db: PoolClient, token: string) {
  const {
    rows: [record],
  } = await db.query('select * from session_info($1)', [digest(token)])
  if (record)
    await db.query("select set_config('hoa.actor',$1,true),set_config('hoa.token',$2,true)", [
      record.actor,
      digest(token),
    ])
  const user: User | null = record?.email
    ? { email: record.email, name: record.name, owner: record.owner }
    : null
  return { actor: record?.actor as string | undefined, user }
}
export const catalog = async (db: PoolClient, all = false) =>
  (
    await db.query<Product>(
      'select id,name,series,height,price,stock,image,banner,description,published,revision from products where published or $1 order by created desc',
      [all],
    )
  ).rows
export async function read(token: string, page: string): Promise<Data> {
  return tx(async (db) => {
    const { user, actor } = await identify(db, token)
    const admin = !!user?.owner && page === 'admin'
    const products = await catalog(db, admin)
    const saved = actor
      ? (await db.query('select product from shelf')).rows.map((i) => i.product)
      : []
    const orders =
      actor && ['account', 'orders', 'admin'].includes(page)
        ? (
            await db.query(
              'select id,created,status,payment,gateway,return_requested,quarantine,tracking,history,items,address,subtotal,shipping,total,discount,coupon from orders where actor=$1 or $2 order by created desc',
              [actor, admin],
            )
          ).rows
        : []
    return {
      carrierRates: process.env.SHIPPING_PROVIDER === 'shiprocket_readonly',
      user,
      products,
      saved,
      orders: JSON.parse(JSON.stringify(orders)),
    }
  })
}
