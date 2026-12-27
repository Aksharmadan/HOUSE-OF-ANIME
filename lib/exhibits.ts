import { z } from 'zod'
import sharp from 'sharp'
import type { PoolClient } from 'pg'
import { Problem } from './db'
import { studios, type AssetKind, type Exhibit } from './exhibit-types'

const uuid = z.uuid()
const short = z.string().trim().max(110)
const prose = z.string().trim().max(950)
const angle = z.number().min(-360).max(360)
const point = z.number().min(-20).max(20)
const cm = z.number().positive().max(500).optional()
const config = z.object({
  variants: z
    .array(z.string().regex(/^[a-z0-9-]{1,64}$/))
    .max(8)
    .optional(),
  tags: z.array(z.string().trim().min(1).max(40)).max(12).optional(),
  enabled: z.boolean(),
  accent: z.string().regex(/^#[\da-f]{6}$/i),
  lettering: short,
  hero: uuid.optional(),
  poster: uuid.optional(),
  photos: z.array(uuid).max(12),
  frames: z
    .array(uuid)
    .max(36)
    .refine((v) => (v.length === 0 || v.length >= 8) && new Set(v).size === v.length),
  model: uuid.optional(),
  usdz: uuid.optional(),
  video: uuid.optional(),
  featureFilm: z.boolean().optional(),
  chapters: z.array(z.object({ image: uuid, title: short.min(2), detail: prose.min(2) })).max(8),
  hotspots: z
    .array(
      z.object({
        title: short.min(2),
        detail: prose.min(2),
        position: z.tuple([point, point, point]),
      }),
    )
    .max(16),
  measurements: z.object({ height: cm, width: cm, depth: cm, material: short }),
  orbit: z.tuple([angle, z.number().min(1).max(179)]),
  orientation: z.tuple([angle, angle, angle]),
  scale: z.number().min(0.01).max(100),
  studio: z.enum(studios),
  ar: z.boolean(),
  placement: z.enum(['floor', 'wall']),
  nativeScaleVerified: z.boolean(),
})
export const assetLimits = { photo: 4_000_000, glb: 8_000_000, usdz: 12_000_000, video: 15_000_000 }
export const assetMime: Record<AssetKind, string> = {
  photo: 'image/webp',
  glb: 'model/gltf-binary',
  usdz: 'model/vnd.usdz+zip',
  video: 'video/mp4',
}

export function exhibitAssets(x: Exhibit) {
  const groups = {
    photo: [x.hero, x.poster, ...x.photos, ...x.frames, ...x.chapters.map((c) => c.image)],
    glb: [x.model],
    usdz: [x.usdz],
    video: [x.video],
  }
  return Object.entries(groups).flatMap(([kind, ids]) =>
    ids.flatMap((id) => (id ? [{ id, kind }] : [])),
  )
}

export async function saveExhibit(db: PoolClient, input: unknown) {
  const { product, revision, publish, exhibit } = z
    .object({
      product: z.string().max(64),
      revision: z.number().int().min(0),
      publish: z.boolean(),
      exhibit: config,
    })
    .parse(input)
  const locked = await db.query('select height from products where id=$1 for update', [product])
  if (!locked.rowCount) throw new Problem('Choose an existing product.', 404)
  const current = (await db.query('select revision from exhibits where product=$1', [product]))
    .rows[0]
  if ((current?.revision ?? 0) !== revision)
    throw new Problem('This showcase changed. Refresh before saving.', 409)
  if (exhibit.hotspots.length && !exhibit.model)
    throw new Problem('Add a GLB before placing hotspots.')
  if (
    exhibit.ar &&
    (!exhibit.model || !exhibit.nativeScaleVerified || !exhibit.measurements.height)
  )
    throw new Problem(
      'AR requires a GLB, a verified height and confirmation of physical model scale.',
    )
  if (exhibit.ar && (exhibit.scale !== 1 || exhibit.orientation.some((value) => value !== 0)))
    throw new Problem(
      'Bake scale and orientation into the exported AR assets. Set preview scale to 1 and angles to 0.',
    )
  if (exhibit.variants?.length) {
    const variants = [...new Set(exhibit.variants)]
    const found = (
      await db.query('select count(*)::int as count from products where id=any($1)', [variants])
    ).rows[0].count
    if (found !== variants.length || variants.includes(product))
      throw new Problem('Choose other existing figures as variants.')
    exhibit.variants = variants
  }
  const assets = exhibitAssets(exhibit)
  const { rows } = await db.query(
    'select id,kind from exhibit_media where product=$1 and id=any($2::uuid[])',
    [product, assets.map((x) => x.id)],
  )
  if (!assets.every((a) => rows.some((r) => r.id === a.id && r.kind === a.kind)))
    throw new Problem('An asset is missing, has the wrong type, or belongs to another product.')
  const data = { ...exhibit, assets: Object.fromEntries(assets.map((a) => [a.id, a.kind])) }
  const r = await db.query(
    `insert into exhibits(product,draft,live) values($1,$2,case when $3 then $2::jsonb end)
     on conflict(product) do update set draft=excluded.draft,live=case when $3 then excluded.draft else exhibits.live end,
     revision=exhibits.revision+1 returning revision,live is not null as published`,
    [product, data, publish],
  )
  return r.rows[0]
}

function validateGlb(bytes: Buffer) {
  if (
    bytes.length < 28 ||
    bytes.toString('ascii', 0, 4) !== 'glTF' ||
    bytes.readUInt32LE(4) !== 2 ||
    bytes.readUInt32LE(8) !== bytes.length
  )
    throw new Problem('Choose a binary glTF 2.0 model (.glb).')
  const n = bytes.readUInt32LE(12)
  if (n < 2 || n + 20 > bytes.length || bytes.toString('ascii', 16, 20) !== 'JSON')
    throw new Problem('The GLB JSON chunk is invalid.')
  const model = z
    .object({
      asset: z.object({ version: z.literal('2.0') }),
      meshes: z.array(z.unknown()).min(1).max(500),
      buffers: z
        .array(z.object({ uri: z.never().optional() }))
        .max(1)
        .optional(),
      images: z
        .array(
          z.object({
            uri: z.never().optional(),
            bufferView: z.number().int().nonnegative(),
            mimeType: z.enum(['image/png', 'image/jpeg', 'image/webp', 'image/ktx2']),
          }),
        )
        .max(96)
        .optional(),
    })
    .safeParse(JSON.parse(bytes.toString('utf8', 20, 20 + n)))
  if (!model.success)
    throw new Problem('Export a self-contained GLB with embedded textures and geometry.')
}
function validateUsdz(bytes: Buffer) {
  let offset = 0,
    clips = 0
  while (offset + 30 <= bytes.length && bytes.readUInt32LE(offset) === 0x04034b50) {
    const packed = bytes.readUInt32LE(offset + 18),
      size = bytes.readUInt32LE(offset + 22)
    const nameLength = bytes.readUInt16LE(offset + 26),
      extra = bytes.readUInt16LE(offset + 28)
    const start = offset + 30 + nameLength + extra
    const name = bytes.toString('utf8', offset + 30, offset + 30 + nameLength)
    if (
      start + size > bytes.length ||
      start % 64 ||
      !size ||
      packed !== size ||
      bytes.readUInt16LE(offset + 8) !== 0 ||
      (bytes.readUInt16LE(offset + 6) & 9) !== 0 ||
      !/^[a-z0-9._/-]+$/i.test(name) ||
      name.startsWith('/') ||
      name.split('/').includes('..') ||
      !/\.(usd[ac]?|png|jpe?g|webp|avif|exr)$/i.test(name) ||
      (!clips && !/\.usd[ac]?$/i.test(name))
    )
      throw new Problem('Choose an uncompressed, 64-byte aligned USDZ with a USD root layer.')
    offset = start + size
    if (++clips > 128) throw new Problem('This USDZ has too many entries.')
  }
  if (!clips || offset + 46 > bytes.length || bytes.readUInt32LE(offset) !== 0x02014b50)
    throw new Problem('Choose a valid USDZ package.')
}
export async function prepareAsset(kind: AssetKind, bytes: Buffer) {
  if (bytes.length <= 0 || bytes.length > assetLimits[kind])
    throw new Problem('This file exceeds the upload limit.', 413)
  if (kind === 'photo') {
    try {
      const source = sharp(bytes, { limitInputPixels: 24_000_000 })
      const meta = await source.metadata()
      if (!['jpeg', 'png', 'webp'].includes(meta.format) || (meta.pages ?? 1) > 1)
        throw Error('format')
      return await source
        .rotate()
        .resize(2200, 2200, { fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 88 })
        .toBuffer()
    } catch {
      throw new Problem('Choose a still JPEG, PNG or WebP of up to 24 megapixels.')
    }
  }
  if (kind === 'glb') validateGlb(bytes)
  if (kind === 'usdz') validateUsdz(bytes)
  if (
    kind === 'video' &&
    (bytes.length < 24 ||
      bytes.toString('ascii', 4, 8) !== 'ftyp' ||
      bytes.readUInt32BE(0) > bytes.length)
  )
    throw new Problem('Choose an MP4 file encoded for the web.')
  return bytes
}
