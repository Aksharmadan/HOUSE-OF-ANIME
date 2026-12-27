import { cookies } from 'next/headers'
import { z } from 'zod'
import { binaryBody, failure } from '../../../lib/http'
import { Problem, identify, tx } from '../../../lib/db'
import { assetLimits, prepareAsset } from '../../../lib/exhibits'

export async function POST(req: Request) {
  try {
    if (req.headers.get('origin') !== process.env.STORE_ORIGIN)
      throw new Problem('Invalid request origin.', 403)
    const { searchParams } = new URL(req.url)
    const product = z
      .string()
      .regex(/^[a-z0-9-]{1,64}$/)
      .parse(searchParams.get('product'))
    const kind = z.enum(['photo', 'glb', 'usdz', 'video']).parse(searchParams.get('kind'))
    const token = (await cookies()).get('hoa')?.value || ''
    const permitted = async () => tx(async (db) => (await identify(db, token)).user?.owner)
    if (!(await permitted())) throw new Problem('Owner access required.', 403)
    const asset = await prepareAsset(kind, await binaryBody(req, assetLimits[kind]))
    const result = await tx(async (db) => {
      if (!(await identify(db, token)).user?.owner) throw new Problem('Owner session expired.', 403)
      if (!(await db.query('select id from products where id=$1 for update', [product])).rowCount)
        throw new Problem('Product unavailable.', 404)
      const used = Number(
        (
          await db.query(
            'select coalesce(sum(octet_length(content)),0) as bytes,count(*)::int as items from exhibit_media where product=$1',
            [product],
          )
        ).rows[0].bytes,
      )
      if (used + asset.length > 65_000_000)
        throw new Problem('This product reached its 65 MB media allowance.', 413)
      return (
        await db.query(
          'insert into exhibit_media(product,kind,content) values($1,$2,$3) returning id',
          [product, kind, asset],
        )
      ).rows[0]
    })
    return Response.json(result, { status: 201, headers: { 'Cache-Control': 'private, no-store' } })
  } catch (e) {
    return failure(e)
  }
}
