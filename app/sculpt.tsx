'use client'
import { useEffect, useState } from 'react'
import dynamic from 'next/dynamic'
import type { Product } from '../lib/types'
import type { Exhibit } from '../lib/exhibit-types'
import { generatedSource } from '../lib/geometry'
import { api, message } from './ui'
const Stage = dynamic(() => import('./model-stage'), {
  ssr: false,
  loading: () => <p role="status">Opening 3D preview…</p>,
})
const previewSettings: Exhibit = {
  enabled: true,
  accent: '#ff8c58',
  lettering: '',
  photos: [],
  frames: [],
  chapters: [],
  hotspots: [],
  measurements: { material: '' },
  orbit: [0, 85],
  orientation: [0, 0, 0],
  scale: 1,
  studio: 'exhibition',
  ar: false,
  placement: 'floor',
  nativeScaleVerified: false,
}
export function Sculpt({ p, onReady }: { p: Product; onReady?: () => void }) {
  const [full, setFull] = useState(false)
  return (
    <div className="stack">
      <small>
        AI reconstruction from one photo. Shape, colours and unseen details are approximate.{' '}
        {onReady
          ? 'Compare with your stock before approving.'
          : 'The rear and sides are AI estimates. Use studio photos or verified models for exact details.'}
      </small>
      {!onReady && (
        <button
          type="button"
          className="outline"
          aria-pressed={full}
          onClick={() => setFull(!full)}
        >
          Explore full rotation
        </button>
      )}
      <Stage
        exhibit={previewSettings}
        name={p.name + ' · AI approximation'}
        poster={p.image}
        source={generatedSource(p)}
        frontOnly={!onReady && !full}
        inferred
        onReady={onReady}
        preview
      />
    </div>
  )
}
export function ReviewSculpt({
  p,
  onChange,
}: {
  p: Product
  onChange: (id: string, state: Product['generation']) => void
}) {
  const [state, set] = useState(p.generation),
    [busy, wait] = useState(false),
    [error, fail] = useState(''),
    [open, show] = useState(false)
  const [seen, viewed] = useState(false)
  const pending = state === 'queued' || state === 'building'
  useEffect(() => {
    if (!pending) return
    let active = true
    const timer = setInterval(() => {
      if (document.hidden) return
      api('sculpt', { id: p.sculpt, product: p.id, change: 'read' })
        .then((r) => {
          if (active) {
            set(r.state)
            onChange(p.sculpt!, r.state)
            fail('')
          }
        })
        .catch((e) => {
          if (active) fail(message(e))
        })
    }, 6000)
    return () => {
      active = false
      clearInterval(timer)
    }
  }, [p.id, p.sculpt, pending])
  async function change(action: string) {
    wait(true)
    fail('')
    try {
      const r = await api('sculpt', { id: p.sculpt, product: p.id, change: action })
      set(r.state)
      onChange(p.sculpt!, r.state)
    } catch (e) {
      fail(message(e))
    } finally {
      wait(false)
    }
  }
  if (!p.sculpt) return null
  return (
    <div className="box stack">
      <h3>Photo to 3D</h3>
      <p role="status">
        {state === 'queued'
          ? 'Queued for the local 3D worker. You can close this window.'
          : state === 'building'
            ? 'Building a model from your photo…'
            : state === 'review'
              ? 'Private draft ready. Check the face, hands, base and back before publishing.'
              : state === 'published'
                ? 'Approved for the product page. A published studio GLB takes priority.'
                : 'Could not build this model. Try a clear photo with a plain background.'}
      </p>
      {state === 'failed' && (
        <button className="outline" disabled={busy} onClick={() => change('retry')}>
          Retry generation
        </button>
      )}
      {(state === 'published' || state === 'review') && (
        <>
          <button className="outline" type="button" onClick={() => show(!open)}>
            {open ? 'Close 3D review' : 'Review reconstruction'}
          </button>
          {open && <Sculpt p={p} onReady={() => viewed(true)} />}
          {state === 'published' ? (
            <button className="outline" disabled={busy} onClick={() => change('hide')}>
              Hide reconstruction
            </button>
          ) : (
            open && (
              <button
                className="primary"
                disabled={busy || !seen}
                onClick={() => change('publish')}
              >
                Approve AI preview
              </button>
            )
          )}
        </>
      )}
      {error && <div role="alert">{error}</div>}
    </div>
  )
}
