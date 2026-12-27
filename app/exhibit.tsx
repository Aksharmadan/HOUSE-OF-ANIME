'use client'
import dynamic from 'next/dynamic'
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { ArrowLeft, ArrowRight, Maximize, MoveHorizontal, RotateCcw } from 'lucide-react'
import { assetUrl, type Exhibit } from '../lib/exhibit-types'
import type { Product } from '../lib/types'
import { Sculpt } from './sculpt'
import { generatedSource } from '../lib/geometry'
import { filmSource } from './cinema'
import { Modal, useSwipe } from './ui'
const ModelStage = dynamic(() => import('./model-stage'), {
  ssr: false,
  loading: () => <p role="status">Preparing model viewer…</p>,
})

export function ExhibitStage({
  p,
  exhibit,
  preview = false,
}: {
  p: Product
  exhibit?: Exhibit
  preview?: boolean
}) {
  const all = Array.from(
    new Set([
      ...(exhibit?.hero ? [assetUrl(exhibit.hero)] : []),
      p.image,
      ...(exhibit?.photos ?? []).map(assetUrl),
      ...(p.banner ? [p.banner] : []),
    ]),
  )
  const poster = exhibit?.poster ? assetUrl(exhibit.poster) : all[0]
  const [mode, setMode] = useState('Photos'),
    [slide, select] = useState(0),
    [inspect, setInspect] = useState(false)
  const swipe = useSwipe(() => select((slide + 1) % all.length))
  const film = exhibit?.video ? assetUrl(exhibit.video) : preview ? undefined : filmSource(p)
  const kind = [
    'Photos',
    'Photo reel',
    ...(exhibit?.frames.length ? ['360°'] : []),
    ...(exhibit?.model ? ['3D model'] : !preview && generatedSource(p) ? ['3D preview'] : []),
    ...(film ? ['Studio film'] : []),
  ]
  useEffect(() => {
    if (!preview && location.hash === '#3d') {
      if (exhibit?.model) setMode('3D model')
      else if (generatedSource(p)) setMode('3D preview')
    }
  }, [preview, p, exhibit])
  const selected = all[slide] || all[0]
  const viewer =
    mode === 'Photo reel' ? (
      <PhotoReel photos={all} name={p.name} series={p.series} />
    ) : mode === '360°' && exhibit ? (
      <Turntable frames={exhibit.frames} name={p.name} />
    ) : mode === '3D model' && exhibit ? (
      <ModelStage exhibit={exhibit} name={p.name} poster={poster} preview={preview} />
    ) : mode === '3D preview' ? (
      <Sculpt p={p} />
    ) : mode === 'Studio film' && film ? (
      <video
        controls
        playsInline
        preload="metadata"
        muted
        poster={poster}
        src={film}
        aria-label={p.name + ' studio film'}
      />
    ) : (
      <div {...swipe}>
        <button
          type="button"
          className="stage"
          aria-label="Enlarge image"
          onClick={() => setInspect(true)}
        >
          <img className="reveal" key={selected} src={selected} alt={p.name} fetchPriority="high" />
          <Maximize />
        </button>
        {all.length > 1 && (
          <div className="row thumbs">
            {all.map((src, i) => (
              <button
                type="button"
                key={src}
                aria-label={'Photo ' + (i + 1)}
                aria-pressed={i === slide}
                onClick={() => select(i)}
              >
                <img loading="lazy" src={src} alt="" />
              </button>
            ))}
          </div>
        )}
      </div>
    )
  return (
    <div className="exhibit-stage">
      {kind.length > 1 && (
        <div className="mode-strip" role="group" aria-label="Figure viewing modes">
          {kind.map((k) => (
            <button type="button" key={k} aria-pressed={k === mode} onClick={() => setMode(k)}>
              {k}
            </button>
          ))}
        </div>
      )}
      {!inspect || mode === 'Photos' ? viewer : null}
      {mode !== 'Photos' && (
        <button type="button" className="outline exhibit-inspect" onClick={() => setInspect(true)}>
          <Maximize size={15} /> Enlarge {mode.toLowerCase()}
        </button>
      )}
      {inspect && (
        <Modal title={p.name} wide close={() => setInspect(false)}>
          {mode === 'Photos' ? <Zoom src={selected} name={p.name} /> : viewer}
        </Modal>
      )}
    </div>
  )
}

function PhotoReel({ photos, name, series }: { photos: string[]; name: string; series: string }) {
  const [page, setPage] = useState(0),
    [playing, play] = useState(false)
  const [reduce, setReduced] = useState(false)
  useEffect(() => {
    const pref = matchMedia('(prefers-reduced-motion: reduce)')
    const update = () => {
      setReduced(pref.matches)
      if (pref.matches) play(false)
    }
    update()
    pref.addEventListener('change', update)
    return () => pref.removeEventListener('change', update)
  }, [])
  useEffect(() => {
    if (!playing) return
    const timer = window.setTimeout(() => {
      if (page + 1 < photos.length) setPage(page + 1)
      else play(false)
    }, 4400)
    return () => window.clearTimeout(timer)
  }, [page, photos.length, playing])
  return (
    <div className="photo-reel stack">
      <div className="reel-picture" data-playing={playing}>
        <img key={page} src={photos[page]} alt={name + ' studio photograph ' + (page + 1)} />
        <div>
          <small>{series}</small>
          <strong>{name}</strong>
        </div>
      </div>
      <div className="view-actions reflow">
        {!reduce && (
          <button
            type="button"
            className="outline"
            onClick={() => {
              if (!playing) setPage(0)
              play(!playing)
            }}
          >
            {playing ? 'Pause reel' : 'Play reel'}
          </button>
        )}
        {photos.length > 1 && (
          <>
            <button
              type="button"
              aria-label="Previous reel photo"
              onClick={() => {
                play(false)
                setPage((page + photos.length - 1) % photos.length)
              }}
            >
              <ArrowLeft size={18} />
            </button>
            <output>
              {page + 1} / {photos.length}
            </output>
            <button
              type="button"
              aria-label="Next reel photo"
              onClick={() => {
                play(false)
                setPage((page + 1) % photos.length)
              }}
            >
              <ArrowRight size={18} />
            </button>
          </>
        )}
      </div>
    </div>
  )
}

function Turntable({ frames, name }: { frames: string[]; name: string }) {
  const [frame, setFrame] = useState(0),
    [auto, setAuto] = useState(false),
    [broken, fail] = useState(false)
  const pointer = useRef<{ x: number; frame: number } | null>(null)
  const step = (delta: number) => setFrame((f) => (f + delta + frames.length) % frames.length)
  useEffect(() => {
    if (!auto || broken) return
    const timer = window.setInterval(() => step(1), 150)
    return () => window.clearInterval(timer)
  }, [auto, broken, frames.length])
  useEffect(() => {
    if (broken) return
    for (const i of [frame + 1, frame + 2, frame - 1]) {
      const image = new Image()
      image.src = assetUrl(frames[(i + frames.length) % frames.length])
    }
  }, [frame, frames, broken])
  return (
    <div className="stack">
      {broken ? (
        <p role="status">A rotation frame couldn’t load. Select Photos to keep exploring.</p>
      ) : (
        <div
          className="turntable"
          role="group"
          aria-label={name + ' photographic rotation'}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId)
            pointer.current = { x: e.clientX, frame }
            setAuto(false)
          }}
          onPointerMove={(e) => {
            if (pointer.current) {
              const d = Math.round((pointer.current.x - e.clientX) / 14)
              setFrame(
                (((pointer.current.frame + d) % frames.length) + frames.length) % frames.length,
              )
            }
          }}
          onPointerUp={() => {
            pointer.current = null
          }}
          onPointerCancel={() => {
            pointer.current = null
          }}
        >
          <img
            src={assetUrl(frames[frame])}
            alt={name + ' angle ' + (frame + 1)}
            draggable={false}
            onError={() => fail(true)}
          />
          <span>
            <MoveHorizontal size={16} /> Drag to turn
          </span>
        </div>
      )}
      <div className="view-actions reflow">
        <button type="button" aria-label="Previous angle" onClick={() => step(-1)}>
          <ArrowLeft size={19} />
        </button>
        <output>
          {frame + 1} / {frames.length}
        </output>
        <button type="button" aria-label="Next angle" onClick={() => step(1)}>
          <ArrowRight size={19} />
        </button>
        <button
          type="button"
          className="outline"
          aria-pressed={auto}
          onClick={() => setAuto(!auto)}
        >
          Auto rotate
        </button>
        <button
          type="button"
          className="outline"
          onClick={() => {
            setAuto(false)
            setFrame(0)
            fail(false)
          }}
        >
          <RotateCcw size={16} /> Reset
        </button>
      </div>
    </div>
  )
}
export function Zoom({ src, name }: { src: string; name: string }) {
  const [zoom, set] = useState(false)
  return (
    <button
      type="button"
      className="inspect"
      aria-label={zoom ? 'Reset zoom 1×' : 'Zoom in 2×'}
      aria-pressed={zoom}
      onClick={() => set(!zoom)}
      onPointerMove={(e) => {
        const box = e.currentTarget.getBoundingClientRect()
        e.currentTarget.style.setProperty('--x', (100 * (e.clientX - box.left)) / box.width + '%')
        e.currentTarget.style.setProperty('--y', (100 * (e.clientY - box.top)) / box.height + '%')
      }}
    >
      <img className="fullPhoto" src={src} alt={name} />
      <span>{zoom ? '1×' : '2×'}</span>
    </button>
  )
}
export function SizeGuide({ height, name }: { height: number; name: string }) {
  const [ref, setRef] = useState('phone')
  const objects = {
    phone: { name: 'Example smartphone', cm: 15 },
    ruler: { name: 'Metric ruler', cm: 30 },
  }
  const chosen = objects[ref as keyof typeof objects],
    max = Math.max(height, chosen.cm)
  return (
    <section className="size-guide box" aria-labelledby="size-title">
      <div>
        <p className="label">Physical dimensions</p>
        <h2 id="size-title">How it fits</h2>
        <p>
          {name} is listed at {height} cm tall. The bars share a scale relative to one another.
        </p>
        <label>
          Compare with{' '}
          <select value={ref} onChange={(e) => setRef(e.target.value)}>
            <option value="phone">15 cm example phone</option>
            <option value="ruler">30 cm ruler</option>
          </select>
        </label>
      </div>
      <div className="size-chart">
        <div>
          <strong>Figure · {height} cm</strong>
          <span style={{ width: (100 * height) / max + '%' }} />
        </div>
        <div>
          <strong>
            {chosen.name} · {chosen.cm} cm
          </strong>
          <span style={{ width: (100 * chosen.cm) / max + '%' }} />
        </div>
      </div>
    </section>
  )
}
export function ExhibitStory({ exhibit }: { exhibit?: Exhibit }) {
  if (!exhibit?.chapters.length) return null
  return (
    <section className="exhibit-story">
      <h2>Through the lens</h2>
      {exhibit.chapters.map((chapter, i) => (
        <article key={i} className="story-chapter">
          <img src={assetUrl(chapter.image)} alt={chapter.title} loading="lazy" />
          <div>
            <h3>{chapter.title}</h3>
            <p>{chapter.detail}</p>
          </div>
        </article>
      ))}
    </section>
  )
}
export type ExhibitTint = CSSProperties & { '--exhibit-accent': string }
