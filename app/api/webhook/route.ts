import { receipt } from '../../../lib/orders'
import { workerTx } from '../../../lib/db'
import { body, failure } from '../../../lib/http'
export async function POST(req: Request) {
  try {
    const raw = await body(req),
      sig = req.headers.get('x-sandbox-signature') || ''
    const result = await workerTx(async (db) => {
      return receipt(db, raw, sig)
    })
    return Response.json({ result })
  } catch (e) {
    return failure(e)
  }
}
