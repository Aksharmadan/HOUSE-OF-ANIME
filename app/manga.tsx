'use client'

import { BookOpen } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

export function MangaSwitch({ initial = false }: { initial?: boolean }) {
  const [ink, toggle] = useState(initial)
  const panels = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!ink) return
    const layer = panels.current!
    const hero = layer.parentElement!
    const reduce = matchMedia('(prefers-reduced-motion:reduce)')
    const track = (e: PointerEvent) => {
      if (reduce.matches || (e.target as HTMLElement).closest('a,button')) return
      const rect = layer.getBoundingClientRect()
      const y = (e.clientY - rect.top) / rect.height
      layer.style.setProperty('--cut', Math.max(18, Math.min(77, y * 100)) + '%')
    }
    const reset = (e: PointerEvent) => {
      if (e.pointerType === 'mouse') layer.style.removeProperty('--cut')
    }
    hero.addEventListener('pointermove', track)
    hero.addEventListener('pointerdown', track)
    hero.addEventListener('pointerleave', reset)
    return () => {
      hero.removeEventListener('pointermove', track)
      hero.removeEventListener('pointerdown', track)
      hero.removeEventListener('pointerleave', reset)
    }
  }, [ink])
  return (
    <>
      <button
        type="button"
        className="manga-toggle"
        aria-pressed={ink}
        onClick={() => toggle(!ink)}
      >
        <BookOpen size={17} /> Manga mode
      </button>
      {ink && (
        <div ref={panels} className="manga-panels" aria-hidden>
          <i />
          <i />
          <svg viewBox="0 0 1000 600" preserveAspectRatio="none">
            {Array.from({ length: 80 }, (_, i) => (
              <path
                key={i}
                transform={'rotate(' + i * 4.5 + ' 700 220)'}
                d={'M700 -690 L' + (701 + (i % 4)) + ' -690 L700 ' + (18 + ((i * 113) % 92)) + 'Z'}
                fill={i % 4 ? 'white' : 'black'}
              />
            ))}
          </svg>
        </div>
      )}
    </>
  )
}
