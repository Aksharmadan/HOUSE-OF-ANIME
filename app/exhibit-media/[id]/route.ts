import { cookies } from 'next/headers'
import { z } from 'zod'
import { identify, tx } from '../../../lib/db'
import { assetMime } from '../../../lib/exhibits'
import type { AssetKind } from '../../../lib/exhibit-types'

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!z.uuid().safeParse(id).success) return new Response(null, { status: 404 })
  const token = (await cookies()).get('hoa')?.value || ''
  return tx(async (db) => {
    await identify(db, token)
    const {
      rows: [asset],
    } = await db.query('select kind,octet_length(content) as size from exhibit_media where id=$1', [
      id,
    ])
    if (!asset) return new Response(null, { status: 404 })
    const headers: Record<string, string> = {
      'Content-Type': assetMime[asset.kind as AssetKind],
      'Cache-Control': 'private, no-store',
      'Accept-Ranges': 'bytes',
    }
    let start = 0,
      end = asset.size - 1
    const range = req.headers.get('range')
    if (range) {
      const matched = /^bytes=(\d*)-(\d*)$/.exec(range)
      if (matched?.[1]) {
        start = Number(matched[1])
        if (matched[2]) end = Math.min(end, Number(matched[2]))
      } else if (matched?.[2]) start = Math.max(0, asset.size - Number(matched[2]))
      else start = asset.size
      if (start >= asset.size || start > end)
        return new Response(null, {
          status: 416,
          headers: { 'Content-Range': `bytes */${asset.size}` },
        })
      headers['Content-Range'] = `bytes ${start}-${end}/${asset.size}`
    }
    const length = end - start + 1
    const {
      rows: [bytes],
    } = await db.query(
      'select substring(content from $2 for $3) as segment from exhibit_media where id=$1',
      [id, start + 1, length],
    )
    if (!bytes) return new Response(null, { status: 404 })
    headers['Content-Length'] = String(length)
    return new Response(new Uint8Array(bytes.segment), { status: range ? 206 : 200, headers })
  })
}
