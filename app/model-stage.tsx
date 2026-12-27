'use client'
import { createElement, useEffect, useRef, useState } from 'react'
import type { ModelViewerElement } from '@google/model-viewer'
import { Box, RotateCcw, Smartphone } from 'lucide-react'
import { assetUrl, studios, type Exhibit, type Studio } from '../lib/exhibit-types'

export default function ModelStage({
  exhibit,
  name,
  poster,
  frontOnly = false,
  inferred = false,
  onReady,
  source,
  preview = false,
}: {
  exhibit: Exhibit
  name: string
  poster: string
  frontOnly?: boolean
  inferred?: boolean
  onReady?: () => void
  source?: string
  preview?: boolean
}) {
  const model = useRef<ModelViewerElement | null>(null)
  const [ready, setReady] = useState(false),
    [loaded, setLoaded] = useState(false),
    [failed, fail] = useState(false)
  const [ar, setAr] = useState(false),
    [hint, setHint] = useState(''),
    [selected, select] = useState<number>()
  const [studio, setStudio] = useState<Studio>(exhibit.studio),
    [rotate, spin] = useState(false)
  const [camera, cameraSet] = useState(exhibit.orbit)
  const [light, setLight] = useState('balanced')
  const baseOrbit = exhibit.orbit.map((x) => x + 'deg').join(' ') + ' auto'
  useEffect(() => {
    let active = true
    import('@google/model-viewer')
      .then(({ ModelViewerElement }) => {
        ModelViewerElement.dracoDecoderLocation = '/viewer-decoders/'
        ModelViewerElement.ktx2TranscoderLocation = '/viewer-decoders/'
        ModelViewerElement.meshoptDecoderLocation = '/viewer-decoders/meshopt_decoder.module.js'
        if (active) setReady(true)
      })
      .catch(() => {
        if (active) fail(true)
      })
    return () => {
      active = false
    }
  }, [])
  useEffect(() => {
    if (!ready) return
    const view = model.current
    if (!view) return
    const refresh = () => {
      if (!view.loaded) return
      setLoaded(true)
      onReady?.()
      const height = view.getDimensions().y * 100
      const verified = exhibit.measurements.height
      const sizeFits = !!verified && Math.abs(height - verified) <= verified * 0.05
      setAr(!preview && view.canActivateAR && sizeFits && exhibit.ar)
      if (exhibit.ar && !sizeFits)
        setHint(
          'Room preview is unavailable because the model height does not match the verified size.',
        )
    }
    const onStatus = (event: Event) => {
      const status = (event as CustomEvent<{ status: string }>).detail.status
      if (status === 'failed')
        setHint(
          'Room preview could not open. Try another supported browser or keep inspecting in 3D.',
        )
      if (status === 'session-started') setHint('Move your phone slowly to find a surface.')
      if (status === 'object-placed')
        setHint('Drag to reposition and rotate. The preview stays at true scale.')
      if (status === 'not-presenting') refresh()
    }
    const onError = () => fail(true)
    view.addEventListener('load', refresh)
    view.addEventListener('ar-status', onStatus)
    view.addEventListener('error', onError)
    refresh()
    return () => {
      view.removeEventListener('load', refresh)
      view.removeEventListener('ar-status', onStatus)
      view.removeEventListener('error', onError)
    }
  }, [ready, preview, exhibit, onReady])
  if (failed)
    return (
      <div className="model-fallback">
        <img src={poster} alt={name} />
        <p role="status">
          The 3D model could not load. The photos and size guide are still available.
        </p>
      </div>
    )
  const arModes = exhibit.usdz ? 'webxr scene-viewer quick-look' : 'webxr scene-viewer'
  const attrs = {
    ref: model,
    src: source ?? assetUrl(exhibit.model!),
    poster,
    alt: name,
    'camera-controls': '',
    ...(frontOnly && {
      'min-camera-orbit': '-40deg 65deg auto',
      'max-camera-orbit': '40deg 105deg auto',
      'disable-pan': '',
    }),
    'camera-orbit': baseOrbit,
    'touch-action': 'pan-y',
    'shadow-intensity': '0.8',
    'environment-image': 'neutral',
    'interaction-prompt': 'none',
    scale: Array(3).fill(exhibit.scale).join(' '),
    orientation: exhibit.orientation.map((x) => x + 'deg').join(' '),
    loading: 'eager',
    reveal: 'auto',
    exposure: light === 'soft' ? '.82' : light === 'bright' ? '1.18' : '1',
    ...(rotate && { 'auto-rotate': '', 'auto-rotate-delay': '0' }),
    ...(exhibit.ar &&
      !preview &&
      windowSafe() && {
        ar: '',
        'ar-modes': arModes,
        'ar-scale': 'fixed',
        'ar-placement': exhibit.placement,
        ...(exhibit.usdz && { 'ios-src': assetUrl(exhibit.usdz) }),
      }),
  }
  function orbit(next: [number, number]) {
    cameraSet(next)
    if (model.current) model.current.cameraOrbit = next.map((x) => x + 'deg').join(' ') + ' auto'
  }
  useEffect(() => {
    if (frontOnly) reset()
  }, [frontOnly])
  function reset() {
    spin(false)
    select(undefined)
    orbit(exhibit.orbit)
    if (model.current) {
      model.current.cameraTarget = 'auto auto auto'
      model.current.jumpCameraToGoal()
    }
  }
  return (
    <div className="model-panel stack">
      <div className="model-stage" data-studio={studio}>
        {!ready ? (
          <img src={poster} alt={name} />
        ) : (
          createElement(
            'model-viewer',
            attrs,
            <button
              className="primary ar-launch"
              slot="ar-button"
              type="button"
              hidden={!ar}
              onClick={() => {
                setHint('Your device may request camera access to place the collectible.')
              }}
            >
              <Smartphone size={17} /> View in your room
            </button>,
            <span slot="progress-bar" className="model-loading" role="status">
              {loaded ? '' : 'Loading 3D model…'}
            </span>,
            ...exhibit.hotspots.map((h, i) => (
              <button
                type="button"
                slot={'hotspot-' + i}
                key={i}
                className="model-pin"
                aria-label={h.title}
                aria-pressed={selected === i}
                data-position={h.position.map((x) => x + 'm').join(' ')}
                onClick={() => select(selected === i ? undefined : i)}
              >
                {i + 1}
              </button>
            )),
          )
        )}
      </div>
      <div className="view-actions reflow">
        <button type="button" className="outline" onClick={reset}>
          <RotateCcw size={16} /> Reset camera
        </button>
        {!frontOnly && (
          <button
            type="button"
            className="outline"
            aria-pressed={rotate}
            onClick={() => spin(!rotate)}
          >
            Auto rotate
          </button>
        )}
        <label>
          Studio{' '}
          <select value={studio} onChange={(e) => setStudio(e.target.value as Studio)}>
            {studios.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </label>
        <label>
          Lighting{' '}
          <select value={light} onChange={(e) => setLight(e.target.value)}>
            <option value="balanced">Balanced</option>
            <option value="soft">Soft</option>
            <option value="bright">Bright</option>
          </select>
        </label>
      </div>
      {inferred && (
        <div className="view-actions" role="group" aria-label="Viewing angles">
          {(
            [
              ['Left angle', -35],
              ['Front', 0],
              ['Right angle', 35],
              ...(!frontOnly ? [['Rear estimate', 180] as const] : []),
            ] as const
          ).map(([label, angle]) => (
            <button
              type="button"
              className="outline"
              key={label}
              onClick={() => orbit([angle, 85])}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      <div className="view-actions reflow">
        <label>
          Camera turn{' '}
          <input
            type="range"
            min={frontOnly ? -40 : -360}
            max={frontOnly ? 40 : 360}
            step="1"
            value={camera[0]}
            onChange={(e) => orbit([+e.target.value, camera[1]])}
          />
        </label>
        <label>
          Camera tilt{' '}
          <input
            type="range"
            min={frontOnly ? 65 : 1}
            max={frontOnly ? 105 : 179}
            step="1"
            value={camera[1]}
            onChange={(e) => orbit([camera[0], +e.target.value])}
          />
        </label>
      </div>
      <small>Studio settings change the preview lighting and background.</small>
      {ar && (
        <small>
          Room preview uses your device camera to detect a surface. House of Anime does not collect
          camera footage.
        </small>
      )}
      {hint && <p role="status">{hint}</p>}
      {exhibit.hotspots.length > 0 && (
        <div className="view-actions reflow">
          {exhibit.hotspots.map((h, i) => (
            <button
              key={i}
              type="button"
              className="outline"
              aria-pressed={selected === i}
              onClick={() => select(selected === i ? undefined : i)}
            >
              <Box size={15} />
              {h.title}
            </button>
          ))}
        </div>
      )}
      {selected !== undefined && (
        <div className="box">
          <strong>{exhibit.hotspots[selected].title}</strong>
          <p>{exhibit.hotspots[selected].detail}</p>
        </div>
      )}
    </div>
  )
}
function windowSafe() {
  return typeof window !== 'undefined' && window.isSecureContext
}
