import type { PoolClient } from 'pg'
import { z } from 'zod'
import { Problem } from './db'

export async function countView(db: PoolClient, data: unknown) {
  const { id, ticket } = z
    .object({ id: z.string().regex(/^[a-z0-9-]{1,64}$/), ticket: z.uuid() })
    .parse(data)
  await db.query('select count_figure_view($1,$2)', [id, ticket])
  return {}
}

export async function insights(db: PoolClient, days: unknown) {
  if (!(await db.query('select is_owner() as allowed')).rows[0].allowed)
    throw new Problem('Owner access required.', 403)
  const span = z.union([z.literal(0), z.literal(7), z.literal(30), z.literal(90)]).parse(days)
  const result = await db.query(
    `
    with window_start as (
      select case when $1::int=0 then '-infinity'::date else (now() at time zone 'Asia/Kolkata')::date-($1::int-1) end as since
    ), paid as (
      select id,items,(created at time zone 'Asia/Kolkata')::date as day from orders,window_start
      where created >= (since::timestamp at time zone 'Asia/Kolkata') and payment='Paid'
        and status in ('Confirmed','Packed','Shipped','Delivered') and not quarantine
    ), daily as (
      select day,count(*) as orders,sum((select sum((item->>'qty')::int) from jsonb_array_elements(items) item)) as units
      from paid group by day
    ), timeline as (
      select (now() at time zone 'Asia/Kolkata')::date-offset_days as day
      from generate_series(0,coalesce(nullif($1::int,0),90)-1) offset_days
    ), daily_views as (
      select day,sum(views) as views from figure_views where day >= (select min(day) from timeline) group by day
    ),
    ranks as (
      select item->>'id' as product,count(distinct id) as orders,sum((item->>'qty')::int) as units
      from paid cross join lateral jsonb_array_elements(items) as item group by 1
    ), seen as (select product,sum(views) as views from figure_views,window_start where day>=since group by product)
    select (select count(*) from paid)::int as total,
      (select json_agg(json_build_object('day',t.day,'orders',coalesce(d.orders,0),'views',coalesce(v.views,0),
        'units',coalesce(d.units,0)) order by t.day)
        from timeline t left join daily d using(day) left join daily_views v using(day)) as trend,
      (select json_build_object('day',day,'orders',orders) from daily order by orders desc,day desc limit 1) as peak,
      coalesce(json_agg(json_build_object('id',p.id,'views',coalesce(v.views,0),'orders',coalesce(r.orders,0),'units',coalesce(r.units,0)) order by p.name),'[]') as rows
    from products p left join ranks r on r.product=p.id left join seen v on v.product=p.id
    where p.published or v.views>0 or r.orders>0`,
    [span],
  )
  return result.rows[0]
}
