'use client'
import dynamic from 'next/dynamic'
import { assetUrl } from '../lib/exhibit-types'
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import {
  ArrowDown,
  ArrowUp,
  Grid2X2,
  Heart,
  Layers3,
  LayoutGrid,
  Share2,
  Sparkles,
} from 'lucide-react'
import {
  rooms,
  type Collectible,
  type Collection,
  type CollectorSettings,
  type Room,
} from '../lib/exhibit-types'
import { link } from '../lib/types'
import { api, Empty, Grid, message, Modal, useShop } from './ui'

const ShelfModel = dynamic(() => import('./model-stage'), { ssr: false })
const roomNames: Record<Room, string> = {
  dark: 'Dark exhibition',
  white: 'White gallery',
  japanese: 'Japanese display',
  modern: 'Collector studio',
}
const sortDate = (date: string) =>
  new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeZone: 'Asia/Kolkata' }).format(
    new Date(date),
  )
function arrangement(ordered: string[], figures: Collectible[]) {
  const byId = new Map(figures.map((f) => [f.id, f]))
  return [...new Set([...ordered, ...byId.keys()])].flatMap((id) =>
    byId.has(id) ? [byId.get(id)!] : [],
  )
}
export function Collector({ data }: { data: Collection }) {
  const { products, user, notice, saved, drops } = useShop()
  const [settings, setSettings] = useState(data.settings),
    [figures, replace] = useState(data.figures)
  const [share, setShare] = useState(data.shareKey),
    [sharing, setSharing] = useState(false)
  const [series, filter] = useState(''),
    [character, search] = useState(''),
    [sorting, sort] = useState('latest')
  const [mode, view] = useState('Shelf'),
    [roomModel, setRoomModel] = useState(''),
    [edit, setEdit] = useState(false),
    [selected, inspect] = useState<Collectible>()
  const [busy, wait] = useState(false),
    [error, fail] = useState(''),
    [recent, setRecent] = useState<string[]>([])
  useEffect(() => {
    try {
      const seen = JSON.parse(localStorage.getItem('hoa-recent') || '[]')
      if (Array.isArray(seen)) setRecent(seen.filter((x) => typeof x === 'string').slice(0, 8))
    } catch {}
  }, [])
  const displayed = useMemo(() => {
    const list = arrangement(settings.layout, figures).filter(
      (f) =>
        (!series || f.series === series) &&
        f.name.toLowerCase().includes(character.toLowerCase().trim()),
    )
    if (mode === 'Room' || sorting === 'arranged') return list
    return list.sort(
      (a, b) =>
        (sorting === 'favourites' ? Number(b.favorite) - Number(a.favorite) : 0) ||
        Date.parse(b.date) - Date.parse(a.date),
    )
  }, [figures, settings.layout, series, character, sorting, mode])
  const totals = new Map<string, number>()
  for (const f of figures) totals.set(f.series, (totals.get(f.series) ?? 0) + f.qty)
  const total = figures.reduce((s, f) => s + f.qty, 0)
  const top = Array.from(totals).sort((a, b) => b[1] - a[1])[0]
  const avatar = figures.find((f) => f.id === settings.avatar)
  const achievements = [
    { name: 'First collectible', description: 'One figure delivered', earned: total >= 1 },
    { name: 'On display', description: 'Five figures delivered', earned: total >= 5 },
    { name: 'A full shelf', description: 'Ten figures delivered', earned: total >= 10 },
    { name: 'Across universes', description: 'Five series represented', earned: totals.size >= 5 },
  ].filter((a) => a.earned)
  const seriesTargets = settings.series
    .toLowerCase()
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean)
  const words = (settings.characters + ',' + settings.interests)
    .toLowerCase()
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean)
  const wishSeries = new Set(products.filter((p) => saved.includes(p.id)).map((p) => p.series))
  const owned = new Set(figures.map((f) => f.id))
  const discovery = products
    .filter((p) => p.stock > 0 && !owned.has(p.id))
    .map((p) => {
      const match = seriesTargets.includes(p.series.toLowerCase()) || totals.has(p.series)
      const score =
        (match ? 5 : 0) +
        (saved.includes(p.id) ? 4 : 0) +
        (wishSeries.has(p.series) ? 2 : 0) +
        (words.some((w) =>
          (p.name + ' ' + p.description + ' ' + (p.tags ?? []).join(' ')).toLowerCase().includes(w),
        )
          ? 3
          : 0)
      return { p, score }
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 4)
  const explored = recent.flatMap((id) => products.find((p) => p.id === id) ?? []).slice(0, 4)
  const upcoming = (drops ?? []).filter(
    (d) =>
      d.state === 'published' &&
      Date.parse(d.starts) > Date.now() &&
      d.products.some(
        (p) => seriesTargets.includes(p.series.toLowerCase()) || totals.has(p.series),
      ),
  )
  async function commit(input: object, done: () => void) {
    wait(true)
    fail('')
    try {
      await api('collection', input)
      done()
    } catch (e) {
      fail(message(e))
    } finally {
      wait(false)
    }
  }
  function update(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    const next = {
      ...settings,
      title: String(f.get('title')),
      series: String(f.get('series')),
      characters: String(f.get('characters')),
      interests: String(f.get('interests')),
      avatar: String(f.get('avatar')) || undefined,
    }
    void commit({ kind: 'profile', settings: next }, () => {
      setSettings(next)
      setEdit(false)
      notice('Collection profile saved')
    })
  }
  async function switchShare(enabled: boolean) {
    wait(true)
    fail('')
    try {
      const r = await api('collection', { kind: 'share', enable: enabled })
      setShare(r.shareKey || undefined)
      notice(enabled ? 'Sharing enabled' : 'Public link disabled')
    } catch (e) {
      fail(message(e))
    } finally {
      wait(false)
    }
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(new URL('/collection/' + share, location.origin).href)
      notice('Collection link copied')
    } catch {
      notice('Open the exhibition to copy its URL')
    }
  }
  function rearrange(id: string, delta: number) {
    const order = arrangement(settings.layout, figures).map((f) => f.id)
    const at = order.indexOf(id),
      nextIndex = at + delta
    if (at < 0 || nextIndex < 0 || nextIndex >= order.length) return
    ;[order[at], order[nextIndex]] = [order[nextIndex], order[at]]
    const next = { ...settings, layout: order }
    void commit({ kind: 'profile', settings: next }, () => setSettings(next))
  }
  return (
    <section className="collector stack" aria-labelledby="collection-title">
      <div className="collection-heading">
        <div className="collector-identity">
          {avatar && <img src={avatar.image} alt="" />}
          <div>
            <p className="label">My collection</p>
            <h2 id="collection-title">{settings.title || 'My collection'}</h2>
            <p>
              {user?.name} · Collecting since {sortDate(data.joined)}
            </p>
          </div>
        </div>
        <div className="view-actions">
          <button
            type="button"
            className="outline"
            onClick={() => {
              fail('')
              setEdit(true)
            }}
          >
            Edit collector profile
          </button>
          <button
            type="button"
            className="outline"
            onClick={() => {
              fail('')
              setSharing(true)
            }}
          >
            <Share2 size={17} /> Share
          </button>
        </div>
      </div>
      <div className="collector-stats">
        <div>
          <strong>{total}</strong>
          <span>Collected figures</span>
        </div>
        <div>
          <strong>{totals.size}</strong>
          <span>Anime series</span>
        </div>
        <div>
          <strong>{top?.[0] || '—'}</strong>
          <span>Most collected</span>
        </div>
      </div>
      {(settings.series || settings.characters || settings.interests) && (
        <div className="collector-preferences">
          {settings.series && <span>Favourite series · {settings.series}</span>}
          {settings.characters && <span>Favourite characters · {settings.characters}</span>}
          {settings.interests && <span>Interests · {settings.interests}</span>}
        </div>
      )}
      {!!figures.length ? (
        <div className="stack">
          <div className="collection-toolbar view-actions reflow">
            {['Shelf', 'Gallery', 'Grid', 'Room'].map((m, i) => {
              const Icon = [Layers3, LayoutGrid, Grid2X2, Sparkles][i]
              return (
                <button
                  key={m}
                  type="button"
                  className="outline"
                  aria-pressed={mode === m}
                  onClick={() => view(m)}
                >
                  <Icon size={16} />
                  {m}
                </button>
              )
            })}
            <label>
              Series{' '}
              <select value={series} onChange={(e) => filter(e.target.value)}>
                <option value="">All series</option>
                {Array.from(totals.keys())
                  .sort()
                  .map((s) => (
                    <option key={s}>{s}</option>
                  ))}
              </select>
            </label>
            <label>
              Character{' '}
              <input
                type="search"
                placeholder="Find a figure"
                value={character}
                onChange={(e) => search(e.target.value)}
              />
            </label>
            {mode === 'Room' ? (
              <label>
                Room{' '}
                <select
                  value={settings.room}
                  disabled={busy}
                  onChange={(e) => {
                    const next = { ...settings, room: e.target.value as Room }
                    void commit({ kind: 'profile', settings: next }, () => setSettings(next))
                  }}
                >
                  {rooms.map((r) => (
                    <option key={r} value={r}>
                      {roomNames[r]}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <label>
                Sort{' '}
                <select value={sorting} onChange={(e) => sort(e.target.value)}>
                  <option value="latest">Latest purchase</option>
                  <option value="favourites">Favourites first</option>
                  <option value="arranged">Shelf order</option>
                </select>
              </label>
            )}
          </div>
          {!displayed.length && <p>No figures match these filters.</p>}
          <div
            className="collection-layout"
            data-view={mode.toLowerCase()}
            data-room={settings.room}
          >
            {displayed.map((f) => (
              <article className="owned-card" key={f.id}>
                {roomModel === f.id && mode === 'Room' && f.model ? (
                  <ShelfModel
                    exhibit={f.model}
                    name={f.name}
                    poster={f.model.poster ? assetUrl(f.model.poster) : f.image}
                    preview
                  />
                ) : (
                  <button
                    type="button"
                    className="owned-photo"
                    aria-label={'Inspect ' + f.name}
                    onClick={() => {
                      fail('')
                      inspect(f)
                    }}
                  >
                    <img src={f.image} alt="" loading="lazy" />
                  </button>
                )}
                <div className="owned-meta">
                  <small>{f.series}</small>
                  <h3>{f.name}</h3>
                  <span>
                    {f.qty} on shelf{f.archived ? ' · Archived' : ''}
                  </span>
                  {f.favorite && (
                    <Heart size={16} fill="currentColor" aria-label="Favourite collectible" />
                  )}
                </div>
                {mode === 'Room' && f.model && (
                  <button
                    className="outline"
                    type="button"
                    onClick={() => setRoomModel(roomModel === f.id ? '' : f.id)}
                  >
                    {roomModel === f.id ? 'Show photo' : 'Display 3D model'}
                  </button>
                )}
                {mode === 'Room' && (
                  <div className="view-actions">
                    <button
                      type="button"
                      disabled={busy || arrangement(settings.layout, figures)[0]?.id === f.id}
                      aria-label={'Move ' + f.name + ' earlier'}
                      onClick={() => rearrange(f.id, -1)}
                    >
                      <ArrowUp size={17} />
                    </button>
                    <button
                      type="button"
                      disabled={busy || arrangement(settings.layout, figures).at(-1)?.id === f.id}
                      aria-label={'Move ' + f.name + ' later'}
                      onClick={() => rearrange(f.id, 1)}
                    >
                      <ArrowDown size={17} />
                    </button>
                  </div>
                )}
              </article>
            ))}
          </div>
        </div>
      ) : (
        <Empty
          title="Your first shelf awaits"
          body="Figures appear here when paid orders are marked delivered."
        />
      )}
      {!!data.growth.length && (
        <details className="box">
          <summary>Collection growth</summary>
          <div className="growth-list">
            {data.growth.slice(-12).map((g) => (
              <div key={g.month}>
                <span>{g.month}</span>
                <span
                  className="growth-bar"
                  style={{
                    width:
                      (100 * g.qty) / Math.max(...data.growth.slice(-12).map((m) => m.qty)) + '%',
                  }}
                />
                <span>{g.qty}</span>
              </div>
            ))}
          </div>
        </details>
      )}
      {!!achievements.length && (
        <section>
          <h3>Collector milestones</h3>
          <div className="collector-milestones">
            {achievements.map((a) => (
              <article key={a.name}>
                <Sparkles size={19} />
                <strong>{a.name}</strong>
                <small>{a.description}</small>
              </article>
            ))}
          </div>
        </section>
      )}
      {!!discovery.length && (
        <section>
          <h3>From your favourite universes</h3>
          <p>Based on your series, interests and wishlist.</p>
          <Grid items={discovery.map((d) => d.p)} />
        </section>
      )}
      {!!explored.length && (
        <section>
          <h3>Recently explored</h3>
          <Grid items={explored} />
        </section>
      )}
      {!!upcoming.length && (
        <section className="box stack">
          <h3>Upcoming releases you may like</h3>
          {upcoming.map((d) => (
            <a key={d.id} href={'/drops/' + d.id}>
              {d.title} · {sortDate(d.starts)}
            </a>
          ))}
        </section>
      )}
      {error && !edit && !selected && !sharing && <p role="alert">{error}</p>}
      {edit && (
        <Modal title="Collector profile" close={() => setEdit(false)}>
          <form className="stack" onSubmit={update}>
            <label>
              Collection title <input name="title" maxLength={55} defaultValue={settings.title} />
            </label>
            <label>
              Favourite anime series{' '}
              <input name="series" maxLength={120} defaultValue={settings.series} />
            </label>
            <label>
              Favourite characters{' '}
              <input name="characters" maxLength={120} defaultValue={settings.characters} />
            </label>
            <label>
              Collector interests{' '}
              <input name="interests" maxLength={180} defaultValue={settings.interests} />
            </label>
            <small>Use commas to separate preferences.</small>
            <label>
              Profile artwork{' '}
              <select name="avatar" defaultValue={settings.avatar ?? ''}>
                <option value="">No avatar</option>
                {figures.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>
            </label>
            {error && <p role="alert">{error}</p>}
            <button className="primary" disabled={busy}>
              Save profile
            </button>
          </form>
        </Modal>
      )}
      {selected && (
        <Modal title={selected.name} close={() => inspect(undefined)}>
          <img className="collection-inspect" src={selected.image} alt={selected.name} />
          <p>
            {selected.series} · {selected.qty} collected · Last purchase {sortDate(selected.date)}
          </p>
          {!selected.archived && (
            <a className="outline" href={link(selected)}>
              Inspect product showcase
            </a>
          )}
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault()
              const f = new FormData(e.currentTarget),
                next = { ...selected, note: String(f.get('note')), favorite: f.has('favorite') }
              void commit(
                { kind: 'note', product: next.id, note: next.note, favorite: next.favorite },
                () => {
                  replace(figures.map((x) => (x.id === next.id ? next : x)))
                  inspect(undefined)
                  notice('Collectible updated')
                },
              )
            }}
          >
            <label>
              Private collection note{' '}
              <textarea name="note" rows={3} maxLength={450} defaultValue={selected.note} />
            </label>
            <label className="row">
              <input type="checkbox" name="favorite" defaultChecked={selected.favorite} /> Favourite
              collectible
            </label>
            {error && <p role="alert">{error}</p>}
            <button className="primary" disabled={busy}>
              Save collectible
            </button>
          </form>
        </Modal>
      )}
      {sharing && (
        <Modal title="Collection visibility" close={() => setSharing(false)}>
          <div className="stack">
            <p>
              Anyone with the link can view your collection title and figure photos. Your name,
              notes, prices and order details stay private.
            </p>
            {share ? (
              <>
                <a className="outline" href={'/collection/' + share}>
                  Open public exhibition
                </a>
                <button type="button" className="outline" onClick={copy}>
                  Copy public link
                </button>
                <button
                  type="button"
                  className="outline"
                  disabled={busy}
                  onClick={() => switchShare(false)}
                >
                  Disable sharing
                </button>
              </>
            ) : (
              <button
                type="button"
                className="primary"
                disabled={busy}
                onClick={() => switchShare(true)}
              >
                Enable public link
              </button>
            )}
            {error && <p role="alert">{error}</p>}
          </div>
        </Modal>
      )}
    </section>
  )
}
