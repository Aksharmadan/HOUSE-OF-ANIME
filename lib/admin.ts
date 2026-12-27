import { z } from 'zod'
import { randomUUID } from 'node:crypto'
import sharp from 'sharp'
import type { PoolClient } from 'pg'
import { Problem } from './db'
export async function edit(db: PoolClient, actor: string, input: unknown) {
  if (!(await db.query('select is_owner() as allowed')).rows[0].allowed)
    throw new Problem('Owner access required.', 403)
  const p = z
    .object({
      id: z
        .string()
        .regex(/^[a-z0-9-]{1,64}$/)
        .optional(),
      name: z.string().trim().min(2).max(55),
      series: z.string().trim().min(2).max(40),
      description: z.string().trim().min(5).max(700),
      published: z.boolean(),
      stock: z.int().min(0).max(100000),
      previous: z.int().optional(),
      revision: z.int().optional(),
      height: z.int().min(1).max(500),
      price: z.int().min(100).max(10000000),
      upload: z.string().max(2800000).optional(),
    })
    .parse(input)
  const id = p.id || randomUUID()
  const {
    rows: [old],
  } = await db.query('select * from products where id=$1 for update', [id])
  if (p.id && (!old || p.previous !== old.stock || p.revision !== old.revision))
    throw new Problem('Inventory changed. Refresh before editing.', 409)
  let image = old?.image
  if (p.upload) {
    try {
      const file = Buffer.from(p.upload, 'base64')
      if (file.length > 2097152) throw Error()
      const photo = sharp(file, { limitInputPixels: 16000000 })
      const meta = await photo.metadata()
      if (!['png', 'jpeg', 'webp'].includes(meta.format) || (meta.pages && meta.pages !== 1))
        throw Error()
      const webp = await photo
        .rotate()
        .resize(1200, 1200, { fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 90 })
        .toBuffer()
      image =
        '/media/' +
        (await db.query('insert into media(content) values ($1) returning id', [webp])).rows[0].id
    } catch {
      throw new Problem('Choose a valid PNG, JPEG or WebP under 2 MB and 16 megapixels.')
    }
  }
  if (!image) throw new Problem('Add an image.')
  await db.query(
    `insert into products(id,name,series,height,price,stock,description,image,published)
     values($1,$2,$3,$4,$5,$6,$7,$8,$9)
     on conflict(id) do update set name=$2,series=$3,height=$4,price=$5,stock=$6,
       description=$7,image=$8,published=$9,
       published_at=case when excluded.published and not products.published
                         then clock_timestamp() else products.published_at end`,
    [id, p.name, p.series, p.height, p.price, p.stock, p.description, image, p.published],
  )
  if (p.upload) {
    await db.query(
      `insert into reconstructions(product,source) values($1,$2)
      on conflict(product) do update set source=excluded.source,id=excluded.id,state='queued',due=now(),attempts=0,lease=null,content=null`,
      [id, image.slice(7)],
    )
    if (old)
      await db.query('update products set banner=null where id=$1 and banner is not null', [id])
  }
  const delta = p.stock - (old?.stock || 0)
  if (delta)
    await db.query(
      "insert into movements(product,amount,reason,reference) values ($1,$2,'Owner adjustment',$3)",
      [id, delta, actor],
    )
  await db.query("insert into audit(actor,action,reference) values ($1,'Product saved',$2)", [
    actor,
    id,
  ])
  return { id }
}
