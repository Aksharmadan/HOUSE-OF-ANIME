import type { Product } from '../lib/types'
export const looks = ['Cinema', 'Manga', 'Neon'] as const
export type Look = (typeof looks)[number]
export type Draft = { cast: Product[]; title: string; look: Look }
export const homeKey = 'hoa-home-cast'
export const storageKey = 'hoa-squad'
const defaults = ['itachi', 'gojo', 'luffy']

export function draftFor(products: Product[], hash: string): Draft {
  const params = new URLSearchParams(hash)
  const ids = [...params.getAll('cast').slice(0, 3), ...defaults]
  const order = ids.flatMap((id) => products.filter((p) => p.id === id))
  const cast = [...new Set([...order, ...products])].slice(0, 3)
  const look = looks.find((l) => l === params.get('style')) || 'Cinema'
  return { cast, title: (params.get('name') || 'Night shift').slice(0, 22), look }
}
export function code(draft: Draft) {
  const params = new URLSearchParams()
  draft.cast.forEach((p) => params.append('cast', p.id))
  params.set('name', draft.title.trim() || 'Night shift')
  params.set('style', draft.look)
  return params.toString()
}
