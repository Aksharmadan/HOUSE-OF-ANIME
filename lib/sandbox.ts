// In-process provider for isolated tests only. No network or real payment instruments.
import { createHmac, timingSafeEqual } from 'node:crypto'
import { z } from 'zod'
import { local, Problem } from './db'
const receipt = z.object({
  id: z.uuid(),
  kind: z.enum(['capture', 'refund']),
  amount: z.int().positive(),
  currency: z.literal('INR'),
  payment: z.string().min(1).max(100),
})
function sign(raw: string) {
  local()
  const key = process.env.SANDBOX_SECRET
  if (!key || key.length < 32) throw new Problem('Sandbox unavailable', 503)
  return createHmac('sha256', key).update(raw).digest('hex')
}
export function simulate(id: string, amount: number, kind: 'capture' | 'refund') {
  const body = JSON.stringify({ id, kind, amount, currency: 'INR', payment: 'test_' + id })
  return { body, signature: sign(body) }
}
export function verify(body: string, signature: string) {
  if (
    !/^[a-f0-9]{64}$/.test(signature) ||
    !timingSafeEqual(Buffer.from(signature), Buffer.from(sign(body)))
  )
    throw new Problem('Invalid receipt', 401)
  return receipt.parse(JSON.parse(body))
}
export function dispatch(id: string, pin: string) {
  local()
  if (!/^[1-9]\d{5}$/.test(pin)) throw new Problem('Check the shipping PIN')
  return 'TEST-' + id.toUpperCase()
}
