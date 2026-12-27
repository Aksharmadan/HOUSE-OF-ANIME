import { Problem } from './db'
import { ZodError } from 'zod'
export async function binaryBody(req: Request, max: number) {
  const reader = req.body?.getReader()
  if (!reader) throw new Problem('Missing request')
  const chunks: Uint8Array[] = []
  let bytes = 0
  for (;;) {
    const part = await reader.read()
    if (part.done) break
    bytes += part.value.length
    if (bytes > max) {
      await reader.cancel()
      throw new Problem('Request too large', 413)
    }
    chunks.push(part.value)
  }
  return Buffer.concat(chunks, bytes)
}
export async function body(req: Request, max = 32768) {
  return (await binaryBody(req, max)).toString()
}
export function failure(e: unknown) {
  if (e instanceof Problem) return Response.json({ error: e.message }, { status: e.status })
  if (e instanceof SyntaxError || e instanceof ZodError)
    return Response.json({ error: 'Check the information entered and try again.' }, { status: 400 })
  console.error(
    JSON.stringify({
      event: 'store_failure',
      at: new Date().toISOString(),
      type: e instanceof Error ? e.name : 'unexpected',
    }),
  )
  return Response.json(
    { error: 'Store temporarily unavailable. Check orders before retrying.' },
    { status: 503 },
  )
}
