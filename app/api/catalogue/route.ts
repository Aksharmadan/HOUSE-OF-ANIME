import { digest, read } from '../../../lib/db'
import { failure } from '../../../lib/http'

// Always read the anonymous shop, including when a signed-in owner visits it.
export async function GET(request: Request) {
  try {
    const { products, dropSkus } = await read('', 'shop')
    const visible = new Set(products.map((p) => p.id))
    const body = JSON.stringify({ products, dropSkus: dropSkus?.filter((id) => visible.has(id)) })
    const etag = 'W/"' + digest(body) + '"'
    const headers = { ETag: etag, 'Cache-Control': 'no-cache', 'Content-Type': 'application/json' }
    if (request.headers.get('if-none-match') === etag) {
      return new Response(null, { headers, status: 304 })
    }
    return new Response(body, { headers })
  } catch (error) {
    return failure(error)
  }
}
