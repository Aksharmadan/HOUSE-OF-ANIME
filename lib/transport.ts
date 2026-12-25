import { timingSafeEqual, createHmac } from 'node:crypto'
import { Problem } from './db'
export function required(key: string, min = 1) {
  const v = process.env[key]
  if (!v || v.trim().length < min) throw new Problem('Provider configuration incomplete.', 503)
  return v
}
export function match(value: string, expected: string) {
  const a = Buffer.from(value),
    b = Buffer.from(expected)
  return !!a.length && a.length === b.length && timingSafeEqual(a, b)
}
export function signed(raw: string, key: string, signature: string) {
  if (!match(signature, createHmac('sha256', key).update(raw).digest('hex')))
    throw new Problem('Invalid signature.', 401)
}
export class ProviderError extends Problem {
  constructor(public upstream: number) {
    super('The provider is unavailable. Check order history before retrying.', 503)
  }
}
export async function send(url: string, headers: Record<string, string>, payload?: object) {
  try {
    const r = await fetch(url, {
      method: payload ? 'POST' : 'GET',
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: payload ? JSON.stringify(payload) : undefined,
    })
    if (!r.ok) throw new ProviderError(r.status)
    return (await r.json()) as unknown
  } catch (e) {
    throw e instanceof ProviderError ? e : new ProviderError(0)
  }
}
