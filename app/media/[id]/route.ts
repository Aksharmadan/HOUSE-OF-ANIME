import { z } from 'zod'
import { tx, identify } from '../../../lib/db'
import { cookies } from 'next/headers'
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!z.uuid().safeParse(id).success) return new Response(null, { status: 404 })
  const token = (await cookies()).get('hoa')?.value || ''
  const image = await tx(async (db) => {
    const { user } = await identify(db, token)
    return (
      await db.query(
        "select content from media where id=$1 and ($2 or exists(select 1 from products where published and image=$3) or shared_image($3) or exists(select 1 from orders where items @> jsonb_build_array(jsonb_build_object('image',$3::text))))",
        [id, !!user?.owner, '/media/' + id],
      )
    ).rows[0]
  })
  return image
    ? new Response(image.content, {
        headers: { 'Content-Type': 'image/webp', 'Cache-Control': 'private, no-store' },
      })
    : new Response(null, { status: 404 })
}
