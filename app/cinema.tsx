'use client'
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { Check, Play, Pause } from 'lucide-react'
import { assetUrl } from '../lib/exhibit-types'
import type { Product } from '../lib/types'

export function filmSource(p: Product) {
  if (p.film) return assetUrl(p.film)
  if ((p.id === 'itachi' || p.id === 'luffy') && p.image === '/art/' + p.id + '.webp')
    return '/films/' + p.id + '.mp4'
}
export function palette(p: Product) {
  const accents: Record<string, string> = {
    itachi: '#ff6c32',
    luffy: '#8bdafa',
    gojo: '#cdadff',
    kakashi: '#77e4ff',
    zoro: '#7ef8cd',
    levi: '#ffcb85',
    naruto: '#ffaa53',
    goku: '#ffcc58',
  }
  return { '--scene': p.accent || accents[p.id] || '#ff9354' } as CSSProperties
}
export function Film({ p, receipt = false }: { p: Product; receipt?: boolean }) {
  const src = filmSource(p)
  const [motion, run] = useState(false),
    [enabled, load] = useState(false),
    [visible, show] = useState(true),
    [failed, fail] = useState(false)
  const video = useRef<HTMLVideoElement>(null),
    root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const reduce = matchMedia('(prefers-reduced-motion:reduce)')
    const update = () => {
      const data = (navigator as Navigator & { connection?: { saveData: boolean } }).connection
        ?.saveData
      const play = !reduce.matches && !data
      run(play)
      load(play)
    }
    update()
    const el = root.current!
    let inside = true
    const visibility = () => show(inside && !document.hidden)
    const observer = new IntersectionObserver(([entry]) => {
      inside = entry.isIntersecting
      visibility()
    })
    observer.observe(el)
    document.addEventListener('visibilitychange', visibility)
    reduce.addEventListener('change', update)
    return () => {
      observer.disconnect()
      reduce.removeEventListener('change', update)
      document.removeEventListener('visibilitychange', visibility)
    }
  }, [])
  useEffect(() => {
    const el = video.current
    if (!el) {
      if (receipt && motion) {
        const timer = setTimeout(() => run(false), 2800)
        return () => clearTimeout(timer)
      }
      return
    }
    let active = true
    if (motion && visible && enabled)
      el.play().catch(() => {
        if (active) run(false)
      })
    else el.pause()
    const timer = receipt ? setTimeout(() => run(false), 2800) : undefined
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [motion, visible, enabled, receipt])
  const moving = motion && visible
  return (
    <>
      <div
        ref={root}
        className={'film-frame ' + (receipt ? 'clip' : '')}
        data-moving={moving}
        data-wide={!!p.banner && !p.film}
        aria-hidden
      >
        <img
          src={p.film ? p.image : p.banner || p.image}
          className="heroPhoto"
          alt=""
          fetchPriority="high"
        />
        {enabled && src && !failed && (
          <video
            ref={video}
            muted
            playsInline
            loop={!receipt}
            src={src}
            onError={() => fail(true)}
            onPlaying={(e) => (e.currentTarget.dataset.playing = 'true')}
          />
        )}
        {(!src || failed) && (
          <div className="ink-trails">
            {Array.from({ length: 16 }, (_, i) => (
              <i
                key={i}
                style={{ left: ((i * 47) % 100) + '%', animationDelay: -i * 0.29 + 's' }}
              />
            ))}
          </div>
        )}
      </div>
      {!receipt && (
        <button
          className="film-button"
          type="button"
          aria-label={motion ? 'Pause scene' : 'Play scene'}
          onClick={() => {
            load(true)
            run(!motion)
          }}
        >
          {motion ? (
            <Pause size={16} fill="currentColor" />
          ) : (
            <Play size={16} fill="currentColor" />
          )}
        </button>
      )}
    </>
  )
}
export function BagArrival({ p, qty }: { p: Product; qty: number }) {
  return (
    <div className="arrival-scene" style={palette(p)} role="status">
      <Film p={p} receipt />
      <div>
        <small>
          <Check size={15} /> Added to bag · {qty}
        </small>
        <strong>{p.name}</strong>
      </div>
    </div>
  )
}
