'use client'
import { useEffect, useState, type ChangeEvent } from 'react'
import { ArrowDown, ArrowUp, Eye, Save as SaveIcon, Trash2, Upload } from 'lucide-react'
import {
  assetUrl,
  studios,
  type AssetKind,
  type Exhibit,
  type ExhibitDraft,
  type Studio,
} from '../lib/exhibit-types'
import type { Product } from '../lib/types'
import { ExhibitStage, ExhibitStory } from './exhibit'
import { api, message, useShop } from './ui'

type PhotoField = 'photos' | 'frames'
type AssetField = 'hero' | 'poster' | 'model' | 'usdz' | 'video'
const initial: Exhibit = {
  enabled: true,
  accent: '#f45c39',
  lettering: '',
  photos: [],
  frames: [],
  chapters: [],
  hotspots: [],
  measurements: { material: '' },
  orbit: [30, 70],
  orientation: [0, 0, 0],
  scale: 1,
  studio: 'exhibition',
  ar: false,
  placement: 'floor',
  nativeScaleVerified: false,
}
const accept = { photo: '.jpg,.jpeg,.png,.webp', glb: '.glb', usdz: '.usdz', video: '.mp4' }
export async function uploadAsset(product: string, kind: AssetKind, file: File) {
  const qs = new URLSearchParams({ product, kind })
  const result = await fetch('/api/exhibit-media?' + qs, { method: 'POST', body: file })
  if (!result.ok) throw Error((await result.json()).error || 'Upload failed.')
  return (await result.json()).id as string
}
export function MediaStudio({ p }: { p: Product }) {
  const { notice, products } = useShop()
  const [draft, update] = useState<Exhibit>(initial),
    [revision, setRevision] = useState(0)
  const [published, setPublished] = useState(false),
    [preview, show] = useState(false)
  const [ready, setReady] = useState(false),
    [busy, wait] = useState(false),
    [error, fail] = useState('')
  useEffect(() => {
    let active = true
    api('exhibit-read', { product: p.id })
      .then((r: ExhibitDraft | null) => {
        if (!active) return
        if (r) {
          update(r.draft)
          setRevision(r.revision)
          setPublished(r.published)
        }
        setReady(true)
      })
      .catch((e) => {
        if (active) fail(message(e))
      })
    return () => {
      active = false
    }
  }, [p.id])
  async function addMedia(
    e: ChangeEvent<HTMLInputElement>,
    kind: AssetKind,
    field: PhotoField | AssetField | 'chapter',
  ) {
    const files = Array.from(e.target.files ?? [])
    e.target.value = ''
    if (!files.length) return
    if (
      (field === 'photos' && draft.photos.length + files.length > 12) ||
      (field === 'frames' && draft.frames.length + files.length > 36)
    ) {
      fail('Keep up to 12 gallery images and 36 rotation frames.')
      return
    }
    wait(true)
    fail('')
    try {
      for (const file of files) {
        const id = await uploadAsset(p.id, kind, file)
        update((old) =>
          field === 'chapter'
            ? { ...old, chapters: [...old.chapters, { image: id, title: '', detail: '' }] }
            : field === 'photos' || field === 'frames'
              ? { ...old, [field]: [...old[field], id] }
              : { ...old, [field]: id },
        )
      }
      notice('Media added to draft')
    } catch (e) {
      fail(message(e))
    } finally {
      wait(false)
    }
  }
  function move(field: PhotoField, at: number, delta: number) {
    const values = [...draft[field]],
      to = at + delta
    ;[values[at], values[to]] = [values[to], values[at]]
    update({ ...draft, [field]: values })
  }
  async function save(publish: boolean) {
    wait(true)
    fail('')
    try {
      const r = await api('exhibit-save', { product: p.id, revision, publish, exhibit: draft })
      setRevision(r.revision)
      setPublished(r.published)
      notice(
        publish
          ? draft.enabled
            ? 'Showcase published'
            : 'Showcase hidden'
          : 'Showcase draft saved',
      )
    } catch (e) {
      fail(message(e))
    } finally {
      wait(false)
    }
  }
  const upload = (
    label: string,
    kind: AssetKind,
    field: PhotoField | AssetField | 'chapter',
    multiple = false,
  ) => (
    <label className="asset-upload">
      <Upload size={17} />
      {label}
      <input
        type="file"
        aria-label={label}
        accept={accept[kind]}
        multiple={multiple}
        disabled={busy}
        onChange={(e) => addMedia(e, kind, field)}
      />
    </label>
  )
  const single = (label: string, kind: AssetKind, field: AssetField) => (
    <div className="asset-single">
      <span>{label}</span>
      {draft[field] ? (
        <>
          {kind === 'photo' ? (
            <img src={assetUrl(draft[field]!)} alt={label} />
          ) : (
            <small>File attached</small>
          )}
          <button
            type="button"
            aria-label={'Remove ' + label}
            onClick={() =>
              update({
                ...draft,
                [field]: undefined,
                ...(field === 'model' ? { ar: false, hotspots: [] } : {}),
              })
            }
          >
            <Trash2 size={16} />
          </button>
        </>
      ) : null}
      {upload((draft[field] ? 'Replace ' : 'Upload ') + label.toLowerCase(), kind, field)}
    </div>
  )
  if (!ready) return <p role={error ? 'alert' : 'status'}>{error || 'Loading studio…'}</p>
  return (
    <div className="stack media-studio">
      <p>
        Upload approved photos for the gallery. Add a sequence shot around the same figure for
        rotation, or attach a GLB for true 3D.
      </p>
      <div className="fields">
        <label className="row">
          <input
            type="checkbox"
            checked={draft.enabled}
            onChange={(e) => update({ ...draft, enabled: e.target.checked })}
          />{' '}
          Showcase enabled
        </label>
        <label>
          Accent{' '}
          <input
            type="color"
            value={draft.accent}
            onChange={(e) => update({ ...draft, accent: e.target.value })}
          />
        </label>
        <label>
          Optional Japanese lettering{' '}
          <input
            maxLength={110}
            value={draft.lettering}
            onChange={(e) => update({ ...draft, lettering: e.target.value })}
          />
        </label>
      </div>
      <details className="box stack">
        <summary>Variants and discovery</summary>
        <label>
          Product tags{' '}
          <input
            maxLength={300}
            defaultValue={draft.tags?.join(', ')}
            onBlur={(e) =>
              update({
                ...draft,
                tags: e.target.value
                  .split(',')
                  .map((x) => x.trim())
                  .filter(Boolean)
                  .slice(0, 12),
              })
            }
          />
        </label>
        <p>
          Link independently stocked figures as variants. Each keeps its own price and checkout
          item.
        </p>
        <div className="fields">
          {products
            .filter((x) => x.id !== p.id)
            .map((x) => (
              <label key={x.id} className="row">
                <input
                  type="checkbox"
                  checked={draft.variants?.includes(x.id) ?? false}
                  disabled={(draft.variants?.length ?? 0) >= 8 && !draft.variants?.includes(x.id)}
                  onChange={(e) =>
                    update({
                      ...draft,
                      variants: e.target.checked
                        ? [...(draft.variants ?? []), x.id]
                        : (draft.variants ?? []).filter((i) => i !== x.id),
                    })
                  }
                />{' '}
                {x.name}
              </label>
            ))}
        </div>
      </details>
      <section className="box stack">
        <h3>Photography and film</h3>
        <div className="asset-slots">
          {single('Hero photo', 'photo', 'hero')}
          {single('Poster photo', 'photo', 'poster')}
          {single('Studio film', 'video', 'video')}
        </div>
        <small>
          Photos up to 4 MB each. Web-ready MP4 up to 15 MB. A muted cut plays on bag confirmation.
        </small>
        {draft.video && (
          <label className="row">
            <input
              type="checkbox"
              checked={!!draft.featureFilm}
              onChange={(e) => update({ ...draft, featureFilm: e.target.checked })}
            />
            Feature this film on the homepage (five newest first)
          </label>
        )}
        {(['photos', 'frames'] as const).map((field) => (
          <div key={field} className="stack">
            <h4>{field === 'photos' ? 'Gallery angles' : 'Photographic rotation'}</h4>
            {field === 'frames' && (
              <p>
                Add 8–36 equally spaced frames in order. Use leading zeros in filenames and choose a
                consistent crop.
              </p>
            )}
            {upload(
              field === 'photos' ? 'Add angle photos' : 'Add rotation frames',
              'photo',
              field,
              true,
            )}
            <ol className="media-order">
              {draft[field].map((id, i) => (
                <li key={id}>
                  <img src={assetUrl(id)} alt={field + ' ' + (i + 1)} loading="lazy" />
                  <button
                    type="button"
                    aria-label={'Move ' + field + ' ' + (i + 1) + ' earlier'}
                    disabled={!i}
                    onClick={() => move(field, i, -1)}
                  >
                    <ArrowUp size={15} />
                  </button>
                  <button
                    type="button"
                    aria-label={'Move ' + field + ' ' + (i + 1) + ' later'}
                    disabled={i === draft[field].length - 1}
                    onClick={() => move(field, i, 1)}
                  >
                    <ArrowDown size={15} />
                  </button>
                  <button
                    type="button"
                    aria-label={'Remove ' + field + ' ' + (i + 1)}
                    onClick={() =>
                      update({ ...draft, [field]: draft[field].filter((x) => x !== id) })
                    }
                  >
                    <Trash2 size={15} />
                  </button>
                </li>
              ))}
            </ol>
          </div>
        ))}
      </section>
      <section className="box stack">
        <h3>Close-up chapters</h3>
        {draft.chapters.map((c, i) => (
          <div className="studio-chapter stack" key={c.image}>
            <img src={assetUrl(c.image)} alt="Close-up preview" />
            <label>
              Chapter title{' '}
              <input
                maxLength={110}
                value={c.title}
                onChange={(e) =>
                  update({
                    ...draft,
                    chapters: draft.chapters.map((x, j) =>
                      j === i ? { ...x, title: e.target.value } : x,
                    ),
                  })
                }
              />
            </label>
            <label>
              Verified detail{' '}
              <textarea
                rows={2}
                maxLength={950}
                value={c.detail}
                onChange={(e) =>
                  update({
                    ...draft,
                    chapters: draft.chapters.map((x, j) =>
                      j === i ? { ...x, detail: e.target.value } : x,
                    ),
                  })
                }
              />
            </label>
            <button
              type="button"
              className="outline"
              onClick={() =>
                update({ ...draft, chapters: draft.chapters.filter((_, j) => j !== i) })
              }
            >
              Remove chapter
            </button>
          </div>
        ))}
        {draft.chapters.length < 8 && upload('Add close-up photo', 'photo', 'chapter')}
      </section>
      <section className="box stack">
        <h3>Verified specifications</h3>
        <div className="fields">
          {(['height', 'width', 'depth'] as const).map((key) => (
            <label key={key}>
              {key} (cm){' '}
              <input
                type="number"
                min=".1"
                max="500"
                step=".1"
                value={draft.measurements[key] ?? ''}
                onChange={(e) =>
                  update({
                    ...draft,
                    measurements: {
                      ...draft.measurements,
                      [key]: e.target.value ? +e.target.value : undefined,
                    },
                  })
                }
              />
            </label>
          ))}
          <label>
            Materials{' '}
            <input
              maxLength={110}
              value={draft.measurements.material}
              onChange={(e) =>
                update({
                  ...draft,
                  measurements: { ...draft.measurements, material: e.target.value },
                })
              }
            />
          </label>
        </div>
      </section>
      <section className="box stack">
        <h3>3D and room preview</h3>
        <div className="asset-slots">
          {single('GLB model', 'glb', 'model')}
          {single('USDZ for Apple', 'usdz', 'usdz')}
        </div>
        <small>
          GLB up to 8 MB with embedded materials. USDZ up to 12 MB. For room preview, export both
          assets in metres at verified physical scale with final orientation baked in.
        </small>
        <div className="fields">
          <label>
            Studio{' '}
            <select
              value={draft.studio}
              onChange={(e) => update({ ...draft, studio: e.target.value as Studio })}
            >
              {studios.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
          <label>
            Scale factor{' '}
            <input
              type="number"
              min=".01"
              max="100"
              step=".01"
              value={draft.scale}
              onChange={(e) => update({ ...draft, scale: +e.target.value })}
            />
          </label>
          {draft.orbit.map((v, i) => (
            <label key={i}>
              {i ? 'Camera tilt' : 'Camera turn'} (°){' '}
              <input
                type="number"
                value={v}
                onChange={(e) =>
                  update({
                    ...draft,
                    orbit: i
                      ? [draft.orbit[0], +e.target.value]
                      : [+e.target.value, draft.orbit[1]],
                  })
                }
              />
            </label>
          ))}
          {draft.orientation.map((v, i) => (
            <label key={i}>
              {['Roll', 'Pitch', 'Yaw'][i]} (°){' '}
              <input
                type="number"
                value={v}
                onChange={(e) =>
                  update({
                    ...draft,
                    orientation: draft.orientation.map((x, j) =>
                      i === j ? +e.target.value : x,
                    ) as Exhibit['orientation'],
                  })
                }
              />
            </label>
          ))}
          <label>
            Placement{' '}
            <select
              value={draft.placement}
              onChange={(e) =>
                update({ ...draft, placement: e.target.value as Exhibit['placement'] })
              }
            >
              <option value="floor">Horizontal surface</option>
              <option value="wall">Wall</option>
            </select>
          </label>
        </div>
        <label className="row">
          <input
            type="checkbox"
            checked={draft.nativeScaleVerified}
            onChange={(e) => update({ ...draft, nativeScaleVerified: e.target.checked })}
          />{' '}
          Verified exported dimensions and orientation
        </label>
        <label className="row">
          <input
            type="checkbox"
            checked={draft.ar}
            disabled={!draft.model}
            onChange={(e) => update({ ...draft, ar: e.target.checked })}
          />{' '}
          Enable View in Your Room on compatible devices
        </label>
        {draft.model && (
          <div className="stack">
            <h4>Model hotspots</h4>
            {draft.hotspots.map((h, i) => (
              <div className="studio-chapter stack" key={i}>
                <label>
                  Hotspot title{' '}
                  <input
                    maxLength={110}
                    value={h.title}
                    onChange={(e) =>
                      update({
                        ...draft,
                        hotspots: draft.hotspots.map((x, j) =>
                          j === i ? { ...x, title: e.target.value } : x,
                        ),
                      })
                    }
                  />
                </label>
                <label>
                  Detail{' '}
                  <textarea
                    rows={2}
                    maxLength={950}
                    value={h.detail}
                    onChange={(e) =>
                      update({
                        ...draft,
                        hotspots: draft.hotspots.map((x, j) =>
                          j === i ? { ...x, detail: e.target.value } : x,
                        ),
                      })
                    }
                  />
                </label>
                <div className="fields">
                  {h.position.map((v, k) => (
                    <label key={k}>
                      {'XYZ'[k]} (m){' '}
                      <input
                        type="number"
                        step=".001"
                        value={v}
                        onChange={(e) =>
                          update({
                            ...draft,
                            hotspots: draft.hotspots.map((x, j) =>
                              j === i
                                ? {
                                    ...x,
                                    position: x.position.map((p, l) =>
                                      l === k ? +e.target.value : p,
                                    ) as typeof h.position,
                                  }
                                : x,
                            ),
                          })
                        }
                      />
                    </label>
                  ))}
                </div>
                <button
                  type="button"
                  className="outline"
                  onClick={() =>
                    update({ ...draft, hotspots: draft.hotspots.filter((_, j) => j !== i) })
                  }
                >
                  Remove hotspot
                </button>
              </div>
            ))}
            {draft.hotspots.length < 16 && (
              <button
                type="button"
                className="outline"
                onClick={() =>
                  update({
                    ...draft,
                    hotspots: [...draft.hotspots, { title: '', detail: '', position: [0, 0, 0] }],
                  })
                }
              >
                Add hotspot
              </button>
            )}
          </div>
        )}
      </section>
      {error && <p role="alert">{error}</p>}
      <div className="view-actions reflow">
        <button type="button" className="outline" onClick={() => show(!preview)}>
          <Eye size={17} />
          {preview ? 'Close preview' : 'Preview draft'}
        </button>
        <button type="button" className="outline" disabled={busy} onClick={() => save(false)}>
          <SaveIcon size={16} /> Save draft
        </button>
        <button type="button" className="primary" disabled={busy} onClick={() => save(true)}>
          {draft.enabled ? 'Publish showcase' : 'Hide showcase'}
        </button>
        {published && <small>A published version exists.</small>}
      </div>
      {preview && (
        <div className="box stack">
          <h3>Draft preview · {p.name}</h3>
          <ExhibitStage p={p} exhibit={draft} preview />
          <ExhibitStory exhibit={draft} />
        </div>
      )}
    </div>
  )
}
