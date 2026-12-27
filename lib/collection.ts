import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import type { PoolClient } from 'pg'
import { Problem } from './db'
import { rooms, type Collection, type Collectible, type CollectorSettings } from './exhibit-types'

const sku = z.string().regex(/^[a-z0-9-]{1,64}$/)
const preferences = z.object({
  title: z.string().trim().max(55),
  series: z.string().trim().max(120),
  characters: z.string().trim().max(120),
  interests: z.string().trim().max(180),
  room: z.enum(rooms),
  layout: z.array(sku).max(80),
  avatar: sku.optional(),
})

async function figures(db: PoolClient, actor: string) {
  return (
    await db.query<Collectible>(
      `
    with owned as (
      select distinct on (i->>'id') i->>'id' as id,i->>'name' as name,
      coalesce(i->>'series',p.series,'Archived series') as series,i->>'image' as image,
      sum((i->>'qty')::int) over(partition by i->>'id')::int as qty,
      max(o.created) over(partition by i->>'id') as date, coalesce(n.note,'') as note,
      coalesce(n.favorite,false) as favorite, not coalesce(p.published,false) as archived,
      case when p.published and e.live->>'enabled'='true' and e.live->>'model' is not null then e.live end as model
      from orders o cross join lateral jsonb_array_elements(o.items) i
      left join products p on p.id=i->>'id'
      left join exhibits e on e.product=p.id
      left join collector_notes n on n.product=p.id and n.actor=o.actor
      where o.actor=$1 and o.status='Delivered' and o.payment='Paid'
      order by i->>'id',o.created desc
    ) select * from owned order by date desc,id`,
      [actor],
    )
  ).rows
}

export async function loadCollection(db: PoolClient, actor: string): Promise<Collection> {
  const {
    rows: [profile],
  } = await db.query('select settings,share_key from collector_profiles where actor=$1', [actor])
  const settings: CollectorSettings = {
    title: 'My collection',
    series: '',
    characters: '',
    interests: '',
    room: 'dark',
    layout: [],
    ...profile?.settings,
  }
  return {
    settings,
    figures: await figures(db, actor),
    joined: (await db.query('select collection_joined() as at')).rows[0].at,
    shareKey: profile?.share_key ?? undefined,
    growth: (
      await db.query(
        `select to_char(date_trunc('month',created at time zone 'Asia/Kolkata'),'YYYY-MM') as month,
    sum((i->>'qty')::int)::int as qty from orders cross join lateral jsonb_array_elements(items) i
    where actor=$1 and status='Delivered' and payment='Paid' group by 1 order by 1`,
        [actor],
      )
    ).rows,
  }
}
export async function updateCollection(db: PoolClient, actor: string, input: unknown) {
  const data = z
    .discriminatedUnion('kind', [
      z.object({ kind: z.literal('profile'), settings: preferences }),
      z.object({ kind: z.literal('share'), enable: z.boolean() }),
      z.object({
        kind: z.literal('note'),
        product: sku,
        note: z.string().trim().max(450),
        favorite: z.boolean(),
      }),
    ])
    .parse(input)
  if (data.kind === 'share') {
    const result = await db.query(
      `insert into collector_profiles(actor,share_key) values($1,$2)
      on conflict(actor) do update set share_key=case when $2::uuid is null then null else coalesce(collector_profiles.share_key,excluded.share_key) end
      returning share_key`,
      [actor, data.enable ? randomUUID() : null],
    )
    return { shareKey: result.rows[0].share_key }
  }
  const owned = new Set((await figures(db, actor)).map((f) => f.id))
  if (data.kind === 'note') {
    if (!owned.has(data.product)) throw new Problem('Collectible unavailable.', 404)
    await db.query(
      `insert into collector_notes(actor,product,note,favorite) values($1,$2,$3,$4)
      on conflict(actor,product) do update set note=excluded.note,favorite=excluded.favorite`,
      [actor, data.product, data.note, data.favorite],
    )
  } else {
    const { settings } = data
    settings.layout = [...new Set(settings.layout)].filter((id) => owned.has(id))
    if (settings.avatar && !owned.has(settings.avatar)) delete settings.avatar
    await db.query(
      `insert into collector_profiles(actor,settings) values($1,$2)
    on conflict(actor) do update set settings=excluded.settings`,
      [actor, settings],
    )
  }
  return {}
}
