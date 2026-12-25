import type { PoolClient } from 'pg'
export async function queue(db: PoolClient, kind: string, id: string, delay = 0) {
  // Hosted Neon has local-only email and no polling worker to keep compute idle.
  if (process.env.STORE_MODE === 'neon_demo' && kind.startsWith('notify-')) return
  await db.query(
    "insert into provider_jobs(id,kind,order_id,due) values($1,$2,$3,now()+$4*interval '1 second') on conflict do nothing",
    [kind + ':' + id, kind, id, delay],
  )
}
