import { z } from 'zod'
import type { PoolClient } from 'pg'
import { Problem } from './db'
import type { Drop, ProductRelease } from './exhibit-types'
import type { Line } from './types'

const slug = z.string().regex(/^[a-z0-9-]{2,64}$/)
const time = z.iso.datetime({ offset: true })

export async function releaseRule(db: PoolClient, product: string) {
  return (await db.query('select * from drop_rules($1)', [product])).rows[0]
}
export async function productRelease(
  db: PoolClient,
  product: Line['id'],
  stock: number,
): Promise<ProductRelease | undefined> {
  const r = await releaseRule(db, product)
  if (!r) return
  return {
    id: r.drop_id,
    starts: r.starts,
    dispatch: r.dispatch ?? undefined,
    terms: r.terms ?? undefined,
    state: r.state === 'published' && r.ends && r.ends.getTime() <= Date.now() ? 'closed' : r.state,
    upcoming: r.starts.getTime() > Date.now(),
    member: r.member,
    authorized: r.authorized,
    available: Math.max(
      0,
      Math.min(r.dispatch ? r.edition : stock, r.edition - r.used, r.customer_limit - r.mine),
    ),
  }
}
export async function drops(
  db: PoolClient,
  actor: string | undefined,
  owner: boolean,
  id?: string,
): Promise<Drop[]> {
  const { rows } = await db.query(
    `
    select d.*, (select jsonb_build_object('reminders',w.reminders,'restock',w.restock)
      from drop_waitlist w where w.drop_id=d.id and w.actor=$2) as waiting
    from collector_drops d where ($1 or d.state<>'draft') and ($3::text is null or d.id=$3)
    order by d.starts asc`,
    [owner, actor ?? null, id ?? null],
  )
  if (!rows.length) return []
  const products = (
    await db.query(
      `
    select i.drop_id,p.id,p.name,p.series,p.image,i.edition,i.customer_limit as cap,
    greatest(0,least(case when r.dispatch is null then p.stock else i.edition end,i.edition-r.used))::int as available
    from drop_products i join products p on p.id=i.product cross join lateral drop_rules(p.id) r
    where i.drop_id=any($1::text[]) and (p.published or $2) order by p.name`,
      [rows.map((r) => r.id), owner],
    )
  ).rows
  for (const row of rows) {
    row.products = products
      .filter((p) => p.drop_id === row.id)
      .map(({ drop_id, ...product }) => product)
    if (row.campaign && z.uuid().safeParse(row.campaign).success) {
      const hasPhoto = (
        await db.query("select 1 from exhibit_media where id=$1 and kind='photo'", [row.campaign])
      ).rowCount
      if (hasPhoto) row.campaignImage = '/exhibit-media/' + row.campaign
    }
    if (owner)
      row.metrics = (
        await db.query('select m.*,drop_conversion($1) as converted from drop_metrics($1) m', [
          row.id,
        ])
      ).rows[0]
  }
  return rows
}
export async function waitlist(db: PoolClient, actor: string, input: unknown) {
  const { id, join, reminders, restock } = z
    .object({ id: slug, join: z.boolean(), reminders: z.boolean(), restock: z.boolean() })
    .parse(input)
  if (!join)
    return db
      .query('delete from drop_waitlist where actor=$1 and drop_id=$2', [actor, id])
      .then(() => ({}))
  if (
    !(
      await db.query(
        "select 1 from collector_drops where id=$1 and state in ('published','postponed')",
        [id],
      )
    ).rowCount
  )
    throw new Problem('This waitlist is unavailable.', 404)
  await db.query(
    `insert into drop_waitlist(actor,drop_id,reminders,restock) values($1,$2,$3,$4)
    on conflict(drop_id,actor) do update set reminders=excluded.reminders,restock=excluded.restock`,
    [actor, id, reminders, restock],
  )
  return {}
}
export async function saveDrop(db: PoolClient, input: unknown) {
  const d = z
    .object({
      id: slug,
      title: z.string().trim().min(3).max(90),
      story: z.string().trim().min(3).max(1500),
      campaign: slug.optional(),
      starts: time,
      ends: time.optional(),
      early: time.optional(),
      dispatch: time.optional(),
      terms: z.string().trim().max(500).optional(),
      access: z.enum(['invite', 'collector']),
      state: z.enum(['draft', 'published', 'postponed', 'cancelled']),
      products: z
        .array(
          z.object({
            id: slug,
            edition: z.number().int().min(1).max(100000),
            cap: z.number().int().min(1).max(10),
          }),
        )
        .min(1)
        .max(12),
    })
    .parse(input)
  if (
    (d.ends && Date.parse(d.ends) <= Date.parse(d.starts)) ||
    (d.early && Date.parse(d.early) >= Date.parse(d.starts)) ||
    (d.dispatch && (Date.parse(d.dispatch) <= Date.parse(d.starts) || !d.terms?.trim()))
  )
    throw new Problem('Check the release, early access, closing and preorder dates and terms.')
  const ids = d.products.map((p) => p.id)
  if (new Set(ids).size !== ids.length || d.products.some((p) => p.cap > p.edition))
    throw new Problem('Check the unique product and edition limits.')
  if (d.campaign && !ids.includes(d.campaign)) {
    const valid =
      z.uuid().safeParse(d.campaign).success &&
      (
        await db.query(
          "select id from exhibit_media where id=$1 and kind='photo' and product=any($2)",
          [d.campaign, ids],
        )
      ).rowCount
    if (!valid) throw new Problem('Choose a campaign image from the selected products.')
  }
  await db.query("select pg_advisory_xact_lock(hashtextextended('drop:'||$1,0))", [d.id])
  const previous = (await db.query('select product from drop_products where drop_id=$1', [d.id]))
    .rows
  if (previous.some((r) => !ids.includes(r.product)))
    throw new Problem('A release product cannot be removed. Postpone or cancel the release.')
  const rows = (
    await db.query('select id,published from products where id=any($1) order by id for update', [
      ids,
    ])
  ).rows
  if (rows.length !== ids.length || (d.state === 'published' && rows.some((r) => !r.published)))
    throw new Problem('All release products must exist and be published before launch.')
  const assigned = (
    await db.query('select product from drop_products where product=any($1) and drop_id<>$2', [
      ids,
      d.id,
    ])
  ).rowCount
  if (assigned) throw new Problem('A selected product already belongs to another release.')
  const old = (await db.query('select dispatch,terms from collector_drops where id=$1', [d.id]))
    .rows[0]
  for (const product of d.products) {
    const r = await releaseRule(db, product.id)
    if (
      r?.used &&
      (product.edition < r.used ||
        (Date.parse(old.dispatch ?? '') !== Date.parse(d.dispatch ?? '') &&
          Boolean(old.dispatch || d.dispatch)) ||
        (old.dispatch && old.terms !== d.terms))
    )
      throw new Problem('Existing allocations protect the edition limit, dispatch date and terms.')
  }
  await db.query(
    `insert into collector_drops(id,title,story,campaign,starts,ends,early,access,dispatch,terms,state)
   values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) on conflict(id) do update set
   title=excluded.title,story=excluded.story,campaign=excluded.campaign,starts=excluded.starts,ends=excluded.ends,
   early=excluded.early,access=excluded.access,dispatch=excluded.dispatch,terms=excluded.terms,state=excluded.state`,
    [
      d.id,
      d.title,
      d.story,
      d.campaign ?? null,
      d.starts,
      d.ends ?? null,
      d.early ?? null,
      d.access,
      d.dispatch ?? null,
      d.terms ?? null,
      d.state,
    ],
  )
  for (const p of d.products)
    await db.query(
      `insert into drop_products(drop_id,product,edition,customer_limit) values($1,$2,$3,$4)
    on conflict(drop_id,product) do update set edition=excluded.edition,customer_limit=excluded.customer_limit`,
      [d.id, p.id, p.edition, p.cap],
    )
  return { id: d.id }
}
export async function setInvite(db: PoolClient, input: unknown) {
  const { id, email, remove } = z
    .object({ id: slug, email: z.email().max(200).toLowerCase(), remove: z.boolean() })
    .parse(input)
  if (!(await db.query('select 1 from collector_drops where id=$1', [id])).rowCount)
    throw new Problem('Save the release first.', 404)
  if (remove) await db.query('delete from drop_invites where drop_id=$1 and email=$2', [id, email])
  else await db.query('insert into drop_invites values($1,$2) on conflict do nothing', [id, email])
  return {}
}

export async function contacts(db: PoolClient, input: unknown) {
  const { id, email } = z
    .object({ id: slug, email: z.email().max(200).toLowerCase().optional() })
    .parse(input)
  if (email)
    await db.query(
      'delete from drop_waitlist where drop_id=$1 and actor=(select id from login_record($2))',
      [id, email],
    )
  return {
    waitlist: (await db.query('select * from drop_contacts($1)', [id])).rows,
    invites: (
      await db.query('select email from drop_invites where drop_id=$1 order by email limit 200', [
        id,
      ])
    ).rows.map((x) => x.email as string),
  }
}
