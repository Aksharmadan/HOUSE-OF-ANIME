import { cookies } from 'next/headers'
import { z } from 'zod'
import { identify, tx } from '../../../lib/db'
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!z.uuid().safeParse(id).success) return new Response(null, { status: 404 })
  const token = (await cookies()).get('hoa')?.value || ''
  return tx(async (db) => {
    await identify(db, token)
    const row = (
      await db.query('select content from reconstructions where id=$1 and content is not null', [
        id,
      ])
    ).rows[0]
    return row
      ? new Response(new Uint8Array(row.content), {
          headers: { 'Content-Type': 'model/gltf-binary', 'Cache-Control': 'private, no-store' },
        })
      : new Response(null, { status: 404 })
  })
}
