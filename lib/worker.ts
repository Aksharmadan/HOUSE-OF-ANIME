import { randomUUID } from 'node:crypto'
import { workerTx } from './db'
import { mail } from './mail'
import { locked, cleanup } from './orders'
import { notifyDrops } from './drop-notifications'
import { processPayment } from './razorpay'
async function runOne() {
  const lease = randomUUID()
  const job = await workerTx(
    async (db) =>
      (
        await db.query(
          `with pending as (select id from provider_jobs where done is null and failed is null and due<=now()
 order by due for update skip locked limit 1) update provider_jobs j set lease=$1,due=now()+interval '2 minutes', attempts=attempts+1
 from pending where j.id=pending.id returning j.*`,
          [lease],
        )
      ).rows[0],
  )
  if (!job) return false
  let state: 'complete' | 'retry' | 'waiting' | 'failed' = 'complete'
  try {
    if (job.kind.startsWith('notify-')) {
      const o = await workerTx((db) => locked(db, job.order_id))
      const status = job.kind.slice(7)
      await mail(
        o.address.email,
        'House of Anime · ' + status + ' · ' + o.id.slice(0, 8),
        'Test order ' +
          o.id +
          ' · ' +
          status +
          '. No physical shipment or charge. Check your account for the latest status.',
        job.id.replaceAll(' ', '-'),
      )
    } else if ((await processPayment(job.kind, job.order_id)) === 'waiting') state = 'waiting'
  } catch {
    state = job.attempts >= 8 ? 'failed' : 'retry'
  }
  if (state === 'waiting' && job.attempts >= 60) state = 'failed'
  const delay = Math.min(900, 15 * 2 ** Math.min(6, job.attempts))
  await workerTx((db) =>
    db.query(
      `update provider_jobs set lease=null,done=case when $3='complete' then now() end,
 failed=case when $3='failed' then now() end,due=now()+$4*interval '1 second' where id=$1 and lease=$2`,
      [job.id, lease, state, delay],
    ),
  )
  if (state === 'failed' || state === 'retry')
    console.error(
      JSON.stringify({ event: 'provider_job', state, kind: job.kind, attempt: job.attempts }),
    )
  return true
}
export async function tick(max = 25) {
  const released = await workerTx(cleanup)
  let jobs = 0
  while (jobs < max && (await runOne())) jobs++
  const dropNotices = await notifyDrops()
  return { released, jobs, dropNotices }
}
export async function health() {
  return workerTx(
    async (db) =>
      (
        await db.query(`select count(*) filter(where failed is not null)::int as failed_jobs,
 count(*) filter(where done is null and failed is null and due<now()-interval '5 minutes')::int as overdue_jobs,
 (select count(*)::int from orders where payment in ('Review','Refund failed')) as exceptions,
 (select count(*)::int from orders where status='Pending' and expires<now()-interval '2 minutes') as stale_holds,
 (select count(*)::int from products p left join
   (select product,sum(amount) as recorded from movements group by product) m on m.product=p.id
   where p.stock<>coalesce(m.recorded,0)) as stock_mismatches
 from provider_jobs`)
      ).rows[0],
  )
}
