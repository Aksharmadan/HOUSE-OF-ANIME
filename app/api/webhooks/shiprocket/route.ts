import { shippingEvent } from '../../../../lib/shiprocket'
import { body, failure } from '../../../../lib/http'
export async function POST(req: Request) {
  try {
    return Response.json({
      result: await shippingEvent(await body(req, 262144), req.headers.get('x-api-key') || ''),
    })
  } catch (e) {
    return failure(e)
  }
}
