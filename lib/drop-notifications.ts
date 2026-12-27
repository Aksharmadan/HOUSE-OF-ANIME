import { workerTx } from './db'
import { mail } from './mail'

export async function notifyDrops(max = 5) {
  let count = 0
  for (let step = 0; step < max; step++) {
    const handled = await workerTx(async (db) => {
      const {
        rows: [row],
      } = await db.query(`
       select w.*,d.title,d.starts,s.available,
         (w.reminders and w.notified is distinct from d.starts) as launching
       from drop_waitlist w join collector_drops d on d.id=w.drop_id
       cross join lateral (
         select exists(select 1 from drop_products p join products i on i.id=p.product
         where p.drop_id=d.id and i.published and (d.dispatch is not null or i.stock>0)
         and p.edition > coalesce((
           select sum(a.qty) from drop_allocations a join orders o on o.id=a.order_id
           where a.drop_id=d.id and a.product=p.product
           and o.status in ('Pending','Confirmed','Packed','Shipped','Delivered','Returned')
           and (o.status<>'Pending' or o.expires>now())
         ),0)) as available
       ) s
       where d.state='published' and d.starts<=now() and (d.ends is null or now()<d.ends)
       and ((w.reminders and w.notified is distinct from d.starts) or (w.restock and w.last_stock is distinct from s.available))
       order by w.joined limit 1 for update of w skip locked`)
      if (!row) return false
      const restocked = row.restock && row.last_stock === false && row.available
      if (row.launching || restocked) {
        const email = (await db.query('select drop_mailbox($1) as email', [row.actor])).rows[0]
          .email
        if (
          email &&
          (process.env.MAIL_PROVIDER !== 'resend_test' || email === process.env.MAIL_TEST_RECIPIENT)
        ) {
          const kind = row.launching ? 'Release opened' : 'Back in stock'
          await mail(
            email,
            kind + ' · ' + row.title,
            'Visit ' +
              process.env.STORE_ORIGIN +
              '/drops/' +
              row.drop_id +
              '. Availability can change. A waitlist place does not reserve stock.',
            [
              'drop',
              row.actor,
              row.drop_id,
              row.starts.toISOString(),
              row.restock_cycle,
              row.launching ? 'release' : 'restock',
            ].join(':'),
          )
        }
      }
      await db.query(
        `update drop_waitlist set last_stock=$3,
        notified=case when $4 then $5 else notified end,
        restock_cycle=restock_cycle+case when $6 then 1 else 0 end
        where actor=$1 and drop_id=$2`,
        [row.actor, row.drop_id, row.available, row.launching, row.starts, restocked],
      )
      return true
    })
    if (!handled) break
    count++
  }
  return count
}
