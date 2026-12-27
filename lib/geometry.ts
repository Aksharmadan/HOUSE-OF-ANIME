import type { Product } from './types'
export function generatedSource(p: Product) {
  if (p.sculpt) return '/sculpt/' + p.sculpt
  if (
    ['itachi', 'luffy', 'kakashi', 'zoro', 'goku', 'naruto', 'levi', 'gojo'].includes(p.id) &&
    p.image === '/art/' + p.id + '.webp'
  )
    return '/models/' + p.id + '.glb'
}
