import { webhook } from '../../../../lib/razorpay'
import { body, failure } from '../../../../lib/http'
export async function POST(req: Request) {
  try {
    return Response.json({
      result: await webhook(
        await body(req, 262144),
        req.headers.get('x-razorpay-signature') || '',
        req.headers.get('x-razorpay-event-id') || '',
      ),
    })
  } catch (e) {
    return failure(e)
  }
}
