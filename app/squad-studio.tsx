'use client'

import { useEffect, useRef, useState, type RefObject } from 'react'
import {
  ArrowUpRight,
  Check,
  Clapperboard,
  Download,
  Image as Picture,
  Link2,
  House,
  Play,
  Shuffle,
  Square,
  X,
} from 'lucide-react'
import { link, money, type Product } from '../lib/types'
import { useShop, Empty, Save } from './ui'
import { compose, duration } from './squad-art'
import './squad.css'

import { draftFor, code, homeKey, storageKey, looks, type Draft } from './squad-data'

function videoType() {
  if (!window.MediaRecorder || !HTMLCanvasElement.prototype.captureStream) return ''
  return (
    ['video/mp4;codecs=avc1.42E028', 'video/webm;codecs=vp8', 'video/webm', 'video/mp4'].find(
      (type) => MediaRecorder.isTypeSupported(type),
    ) || ''
  )
}

type Draw = Awaited<ReturnType<typeof compose>>
function Preview({
  draft,
  busy,
  lock,
  control,
}: {
  control: RefObject<HTMLButtonElement | null>
  draft: Draft
  busy: boolean
  lock: (state: boolean) => void
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const line = useRef<HTMLDivElement>(null)
  const stop = useRef<() => void>(() => {})
  const [draw, setDraw] = useState<Draw>()
  const [error, setError] = useState('')
  const [playing, setPlaying] = useState(false)
  const [mime, setMime] = useState('')
  const [movie, setMovie] = useState('')
  const { cast, title, look } = draft
  useEffect(() => {
    setMime(videoType())
    let active = true
    setDraw(undefined)
    setError('')
    compose(cast, look)
      .then((fn) => {
        if (active) setDraw(() => fn)
      })
      .catch(() => {
        if (active)
          setError('Could not load this artwork. Choose another figure or reload the page.')
      })
    return () => {
      active = false
    }
  }, [cast, look])
  useEffect(() => {
    setMovie('')
    if (draw) draw(canvas.current!, title, duration)
    const cancel = () => {
      if (document.hidden) stop.current()
    }
    document.addEventListener('visibilitychange', cancel)
    return () => {
      document.removeEventListener('visibilitychange', cancel)
      stop.current()
    }
  }, [draw, title])
  useEffect(
    () => () => {
      if (movie) URL.revokeObjectURL(movie)
    },
    [movie],
  )

  function play(exportVideo = false) {
    if (!draw || !canvas.current) return
    stop.current()
    const screen = canvas.current
    let raf = 0,
      recorder: MediaRecorder | undefined,
      stream: MediaStream | undefined
    let cancelled = false
    const chunks: Blob[] = []
    function finish(cancel: boolean) {
      cancelled = cancel
      cancelAnimationFrame(raf)
      if (recorder?.state === 'recording') recorder.stop()
      stream?.getTracks().forEach((track) => track.stop())
      stop.current = () => {}
      setPlaying(false)
      if (cancel || !recorder) lock(false)
      if (line.current) line.current.style.transform = 'scaleX(0)'
      draw!(screen, title, duration)
    }
    stop.current = () => finish(true)
    setError('')
    try {
      draw(screen, title, 0)
      if (exportVideo) {
        lock(true)
        stream = screen.captureStream(30)
        recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 7000000 })
        recorder.ondataavailable = (e) => {
          if (e.data.size) chunks.push(e.data)
        }
        recorder.onerror = () => {
          finish(true)
          setError('Video export failed. You can still save the wallpaper.')
        }
        recorder.onstop = () => {
          if (cancelled) return
          lock(false)
          if (chunks.length) setMovie(URL.createObjectURL(new Blob(chunks, { type: mime })))
          else setError('No frames were recorded. Try saving the wallpaper.')
        }
        recorder.start()
      }
      setPlaying(true)
      const start = performance.now()
      let last = -100
      function tick(time: number) {
        const ms = Math.min(duration, Math.max(0, time - start))
        if (ms - last >= 1000 / 30 - 1 || ms === duration) {
          draw!(screen, title, ms)
          line.current!.style.transform = 'scaleX(' + ms / duration + ')'
          last = ms
        }
        if (ms < duration) raf = requestAnimationFrame(tick)
        else finish(false)
      }
      raf = requestAnimationFrame(tick)
    } catch {
      finish(true)
      setError('This browser could not export video. Try the wallpaper instead.')
    }
  }

  function wallpaper() {
    if (!draw) return
    const frame = document.createElement('canvas')
    frame.width = 1080
    frame.height = 1920
    draw(frame, title, duration)
    frame.toBlob((blob) => {
      if (!blob) {
        setError('Could not save wallpaper. Try again.')
        return
      }
      const a = document.createElement('a')
      a.href = URL.createObjectURL(blob)
      a.download = 'house-of-anime-squad.png'
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 30000)
    })
  }
  return (
    <div className="squad-preview">
      <div className="squad-film">
        <canvas
          width={1080}
          height={1920}
          ref={canvas}
          role="img"
          aria-label={title + ' poster with ' + cast.map((p) => p.name).join(', ')}
        />
        {!draw && <div className="film-loader">{error || 'Preparing artwork…'}</div>}
        <div className="squad-progress" ref={line} />
      </div>
      <div className="squad-exports">
        <button
          ref={control}
          className="primary"
          aria-pressed={playing}
          disabled={!draw}
          onClick={() => (playing ? stop.current() : play())}
        >
          {playing ? (
            <>
              <Square size={16} fill="currentColor" />
              {busy ? 'Cancel export' : 'Stop'}
            </>
          ) : (
            <>
              <Play size={16} fill="currentColor" />
              Play intro · 6s
            </>
          )}
        </button>
        <button className="outline" disabled={!draw || busy} onClick={wallpaper}>
          <Picture size={16} />
          Wallpaper
        </button>
        {movie ? (
          <a
            className="outline"
            href={movie}
            download={'house-of-anime-squad.' + (mime.includes('mp4') ? 'mp4' : 'webm')}
          >
            <Download size={16} />
            Save video
          </a>
        ) : (
          mime && (
            <button className="outline" disabled={!draw || busy} onClick={() => play(true)}>
              <Clapperboard size={16} />
              {busy ? 'Rendering…' : 'Export video'}
            </button>
          )
        )}
      </div>
      <span role="status">
        {busy
          ? 'Keep this tab open while the intro renders.'
          : movie
            ? 'Your video is ready to save.'
            : draw
              ? error
              : ''}
      </span>
    </div>
  )
}

export default function SquadStudio() {
  const { products, notice } = useShop()
  const control = useRef<HTMLButtonElement>(null)
  const [draft, edit] = useState<Draft>(() => draftFor(products, ''))
  const [slot, select] = useState(0)
  const [busy, lock] = useState(false)
  const [loaded, ready] = useState(false)
  const [stored, setStored] = useState(false)
  const [copied, setCopied] = useState('')
  const { cast, look, title } = draft
  useEffect(() => {
    function restore() {
      let saved = ''
      try {
        saved = localStorage.getItem(storageKey) || ''
      } catch {}
      edit(draftFor(products, location.hash.slice(1) || saved))
      ready(true)
    }
    restore()
    window.addEventListener('hashchange', restore)
    return () => window.removeEventListener('hashchange', restore)
  }, [products])
  useEffect(() => {
    if (!loaded) return
    setCopied('')
    try {
      localStorage.setItem(storageKey, code(draft))
      setStored(true)
      // Consume an incoming remix once so reloading restores subsequent edits.
      if (location.hash) history.replaceState(null, '', location.pathname)
    } catch {
      setStored(false)
    }
  }, [draft, loaded])

  function choose(p: Product) {
    const next = cast.slice()
    const from = next.indexOf(p)
    if (from === slot) return
    if (from >= 0) next[from] = next[slot]
    next[slot] = p
    edit({ ...draft, cast: next })
    select((slot + 1) % 3)
  }
  function shuffle() {
    const pool = products.slice()
    const next = cast.map(() => pool.splice(Math.floor(Math.random() * pool.length), 1)[0])
    if (next.every((p, i) => p === cast[i])) next.push(next.shift()!)
    edit({ ...draft, cast: next })
    select(0)
  }
  function feature() {
    try {
      localStorage.setItem(homeKey, code(draft))
      location.assign('/')
    } catch {
      notice('Enable browser storage to feature this squad.')
    }
  }
  async function copy() {
    const url = location.origin + '/studio#' + code(draft)
    try {
      await navigator.clipboard.writeText(url)
      setCopied('Copied')
    } catch {
      setCopied(url)
    }
  }
  if (products.length < 3)
    return (
      <div className="wrap">
        <Empty title="Squad Studio" body="The studio opens when three figures are on display." />
      </div>
    )
  return (
    <section className="squad">
      <div className="squad-heading">
        <div className="label">
          <i />
          House of Anime Originals
        </div>
        <h1>Squad Studio</h1>
        <p>Cast three figures in your own opening sequence.</p>
      </div>
      <div className="squad-preview-track">
        {loaded && <Preview control={control} draft={draft} busy={busy} lock={lock} />}
      </div>
      <div className="squad-edit">
        <fieldset disabled={busy}>
          <div className="row spread">
            <h2>Your lineup</h2>
            <button onClick={shuffle}>
              <Shuffle size={16} /> Shuffle
            </button>
          </div>
          <div className="cast-slots" role="group" aria-label="Lineup">
            {cast.map((p, i) => (
              <button key={i} aria-pressed={slot === i} onClick={() => select(i)}>
                <span>0{i + 1}</span>
                {p.name}
              </button>
            ))}
          </div>
          <p aria-live="polite">
            Pick a figure for slot {slot + 1}. Choose a cast member to swap places.
          </p>
          <div className="squad-roster">
            {products.map((p) => (
              <button
                key={p.id}
                title={p.name}
                aria-label={'Cast ' + p.name}
                aria-pressed={cast.includes(p)}
                onClick={() => choose(p)}
              >
                <img loading="lazy" src={p.image} alt="" />
                {cast.includes(p) && <b>0{cast.indexOf(p) + 1}</b>}
              </button>
            ))}
          </div>
          <label>
            Squad name
            <input
              maxLength={22}
              value={title}
              placeholder="Night shift"
              onChange={(e) => edit({ ...draft, title: e.target.value })}
            />
          </label>
          <div className="cast-looks">
            {looks.map((l) => (
              <button key={l} aria-pressed={look === l} onClick={() => edit({ ...draft, look: l })}>
                <i />
                {l}
              </button>
            ))}
          </div>
          <button
            className="primary cast-replay"
            onClick={() => {
              const btn = control.current
              if (!btn) return
              btn.closest('.squad-preview')?.scrollIntoView({ block: 'center' })
              btn.focus({ preventScroll: true })
              if (btn.getAttribute('aria-pressed') !== 'true') btn.click()
            }}
          >
            <Play size={16} fill="currentColor" />
            Watch your intro
          </button>
        </fieldset>
        <div className="row spread squad-share">
          <button onClick={copy}>
            {copied === 'Copied' ? (
              <>
                <Check size={16} />
                Copied
              </>
            ) : (
              <>
                <Link2 size={17} />
                Copy remix link
              </>
            )}
          </button>
          <button
            disabled={busy}
            onClick={() => {
              edit(draftFor(products, ''))
              history.replaceState(null, '', '/studio')
              select(0)
            }}
          >
            <X size={15} />
            Reset
          </button>
        </div>
        {copied && copied !== 'Copied' && (
          <input
            aria-label="Remix link"
            value={copied}
            readOnly
            onFocus={(e) => e.target.select()}
          />
        )}
        <small>
          {stored && 'Saved on this device. '}Remix links include your squad name, cast and style.
        </small>
        <button className="cast-home outline" disabled={busy} onClick={feature}>
          <House size={17} />
          Show on my homepage
        </button>
      </div>
      <div className="cast-shop">
        <h2>Shop the cast</h2>
        <div>
          {cast.map((p) => (
            <div className="row" key={p.id}>
              <a className="row" href={link(p)}>
                <img src={p.image} alt="" />
                <span>
                  {p.name} <ArrowUpRight size={15} />
                  <small>{money(p.price)}</small>
                </span>
              </a>
              <Save p={p} />
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}
