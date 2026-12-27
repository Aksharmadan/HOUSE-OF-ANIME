'use client'
import { createContext, useContext, useEffect, useRef, type ReactNode } from 'react'
import { generatedSource } from '../lib/geometry'
import { Box, ArrowRight, Heart, Minus, Plus, X } from 'lucide-react'
import { type Product, type Data, type Line, link, money } from '../lib/types'
export async function api(action: string, values: object = {}) {
  const r = await fetch('/api/store', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...values, action }),
  })
  const out = await r.json()
  if (!r.ok) {
    const err = Error(out.error || 'Could not complete this action.')
    if (r.status === 400) err.name = 'ValidationError'
    throw err
  }
  return out
}
export function message(e: unknown) {
  return e instanceof Error && !(e instanceof TypeError)
    ? e.message
    : 'Connection interrupted. Check your orders before trying again.'
}
export const StoreContext = createContext<
  Data & {
    bag: Line[]
    setQty: (id: string, qty: number) => void
    add: (p: Product, count?: number, buy?: boolean) => void
    save: (id: string) => void
    open: (s: string) => void
    notice: (s: string) => void
  }
>(null!)
export const useShop = () => useContext(StoreContext)
export function Brand() {
  return (
    <a className="brand" href="/">
      <img src="/mark.svg" width="42" height="42" alt="" />
      HOUSE OF ANIME
    </a>
  )
}
export function Modal({
  title,
  children,
  close,
  wide = false,
  studio = false,
}: {
  title: string
  children: ReactNode
  close: () => void
  wide?: boolean
  studio?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = ref.current!
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-label={title}
      className={studio ? 'viewer studio-dialog' : wide ? 'viewer' : ''}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div className="inside">
        <div className="row spread">
          <h2>{title}</h2>
          <button aria-label="Close" onClick={close}>
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}
export function Save({ p }: { p: Product }) {
  const { saved, save } = useShop(),
    active = saved.includes(p.id)
  return (
    <button
      aria-pressed={active}
      aria-label={'Save ' + p.name}
      className="save"
      onClick={() => save(p.id)}
    >
      <Heart size={20} fill={active ? 'currentColor' : 'none'} />
    </button>
  )
}
export function Grid({ items }: { items: Product[] }) {
  const { add, dropSkus } = useShop()
  return (
    <div className="grid">
      {items.map((p) => (
        <article key={p.id}>
          <a href={link(p)}>
            <div className="portrait">
              <img loading="lazy" src={p.image} alt={p.name + ' collectible figure'} />
            </div>
            <div className="cardtext">
              <small>{p.series}</small>
              <h3>{p.name}</h3>
              <b>{money(p.price)}</b>
              {!p.stock && <small> · Sold out</small>}
            </div>
          </a>
          {(p.modelReady || generatedSource(p)) && (
            <a
              className="three-shortcut"
              href={link(p) + '#3d'}
              aria-label={'View ' + p.name + ' in 3D'}
            >
              <Box size={15} />
              3D
            </a>
          )}
          <Save p={p} />
          {!!p.stock && !dropSkus?.includes(p.id) && (
            <button
              className="plus"
              aria-label={'Add ' + p.name + ' to bag'}
              onClick={() => add(p)}
            >
              <Plus size={19} />
            </button>
          )}
        </article>
      ))}
    </div>
  )
}
export function Counter({
  value,
  set,
  max,
}: {
  value: number
  set: (v: number) => void
  max: number
}) {
  return (
    <div className="row counter">
      <button aria-label="Decrease quantity" disabled={value <= 1} onClick={() => set(value - 1)}>
        <Minus size={15} />
      </button>
      {value}
      <button
        aria-label="Increase quantity"
        disabled={value >= Math.min(10, max)}
        onClick={() => set(value + 1)}
      >
        <Plus size={15} />
      </button>
    </div>
  )
}
export function Empty({ title, body }: { title: string; body: string }) {
  return (
    <div className="empty">
      <h2>{title}</h2>
      <p>{body}</p>
      <a className="primary" href="/shop">
        Shop all figures <ArrowRight />
      </a>
    </div>
  )
}
export function useSwipe(next: (dir: number) => void) {
  const point = useRef([0, 0])
  return {
    onTouchStart: (e: React.TouchEvent) => {
      point.current = [e.touches[0].clientX, e.touches[0].clientY]
    },
    onTouchEnd: (e: React.TouchEvent) => {
      const dx = e.changedTouches[0].clientX - point.current[0],
        dy = e.changedTouches[0].clientY - point.current[1]
      if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy) * 1.5) next(dx < 0 ? 1 : -1)
    },
  }
}
