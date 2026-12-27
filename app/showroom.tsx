'use client'
import { useEffect, useState } from 'react'
import {
  ArrowRight,
  ArrowLeft,
  ArrowUpRight,
  Search,
  ShoppingBag,
  Truck,
  Package,
  Film,
  Share2,
  ScanLine,
  Clapperboard,
} from 'lucide-react'
import { code, draftFor, homeKey, type Draft } from './squad-data'
import { MangaSwitch } from './manga'
import { FanDiscovery } from './fan-discovery'
import { generatedSource } from '../lib/geometry'
import { Box } from 'lucide-react'
import { Film as Scene, palette } from './cinema'
import { assetUrl } from '../lib/exhibit-types'
import { type Product, link, money, social } from '../lib/types'
import { api, Grid, Save, Empty, Modal, Counter, useShop, useSwipe } from './ui'
import { ExhibitStage, SizeGuide, ExhibitStory, Zoom, type ExhibitTint } from './exhibit'
const seriesLink = (name: string) => '/shop?series=' + encodeURIComponent(name)
export function Series() {
  const { products } = useShop()
  return (
    <div className="series">
      {Array.from(new Set(products.map((p) => p.series))).map((name) => (
        <a href={seriesLink(name)} key={name}>
          <img loading="lazy" alt="" src={products.find((p) => p.series === name)!.image} />
          {name}
          <ArrowUpRight size={18} />
        </a>
      ))}
    </div>
  )
}
function Hero({ list, squad, reset }: { list: Product[]; squad?: Draft; reset: () => void }) {
  const { products } = useShop()
  const [index, select] = useState(0),
    [show, view] = useState(false)
  const p = list[index] ?? list[0],
    step = (n: number) => select((index + n + list.length) % list.length)
  const swipe = useSwipe(step)
  const seal: Record<string, string> = { itachi: 'うちはイタチ', gojo: '五条悟', luffy: 'ルフィ' }
  return (
    <section
      className="hero cinema"
      data-look={squad?.look}
      style={palette(p)}
      aria-label="Featured figures"
      aria-roledescription="carousel"
      {...swipe}
    >
      <Scene key={p.id} p={p} />
      <MangaSwitch initial={squad?.look === 'Manga'} />
      {squad && (
        <div className="my-headliner">
          <a href={'/studio#' + code(squad)}>{squad.title}</a>
          <button onClick={reset}>Restore original</button>
        </div>
      )}
      <div key={'wipe-' + p.id} className="scene-wipe" aria-hidden />
      <div className="heroContent" aria-live="polite">
        <div key={p.id} className="reveal">
          <div className="label">
            <i />
            {p.series}
          </div>
          <div className="name">
            <h1
              className={
                p.name.length > 17 || p.name.split(' ').some((w) => w.length > 8) ? 'long-name' : ''
              }
            >
              <span className="first-line">{p.name.split(' ').slice(0, -1).join(' ')}</span>
              {p.name.split(' ').pop()}
            </h1>
            {seal[p.id] && (
              <span lang="ja" aria-hidden>
                {seal[p.id]}
              </span>
            )}
          </div>
          <div className="row heroActions">
            <a className="primary" href={link(p)}>
              View figure <span>{money(p.price)}</span>
            </a>
            {products.length >= 3 && (
              <a
                className="outline cast-cta"
                href={squad ? '/studio#' + code(squad) : '/studio#cast=' + encodeURIComponent(p.id)}
              >
                <Clapperboard size={18} /> {squad ? 'Edit squad' : 'Build a squad'}
              </a>
            )}
          </div>
        </div>
      </div>
      <div className="row spread controls">
        <div className="row">
          {list.length > 1 && (
            <>
              <button onClick={() => step(-1)} aria-label="Previous figure">
                <ArrowLeft />
              </button>
              <button onClick={() => step(1)} aria-label="Next figure">
                <ArrowRight />
              </button>
              <span className="meter">
                0{index + 1}
                <i>
                  <em
                    style={{
                      width: 100 / list.length + '%',
                      left: (index * 100) / list.length + '%',
                    }}
                  />
                </i>
                <span>0{list.length}</span>
              </span>
            </>
          )}
        </div>
        <div className="scene-rail">
          {list.map((item, i) => (
            <button
              type="button"
              key={item.id}
              aria-label={'Feature ' + item.name}
              aria-pressed={i === index}
              onClick={() => select(i)}
            >
              <img src={item.image} alt="" />
            </button>
          ))}
        </div>
        <div className="row scene-links">
          {(p.modelReady || generatedSource(p)) && (
            <a className="full" href={link(p) + '#3d'}>
              <Box size={19} />
              3D view
            </a>
          )}
          <button className="full" onClick={() => view(true)}>
            <ScanLine size={20} />
            Full view
          </button>
        </div>
      </div>
      {show && (
        <Modal wide title={p.name} close={() => view(false)}>
          <Zoom src={p.image} name={p.name} />
          <a className="primary" href={link(p)}>
            View figure <ArrowRight />
          </a>
        </Modal>
      )}
    </section>
  )
}
function RecentlyViewed() {
  const { products } = useShop()
  const [ids, setIds] = useState<string[]>([])
  useEffect(() => {
    try {
      const value: unknown = JSON.parse(localStorage.getItem('hoa-recent') || '[]')
      if (Array.isArray(value))
        setIds(value.filter((id): id is string => typeof id === 'string').slice(0, 4))
    } catch {}
  }, [])
  const figures = ids.flatMap((id) => products.filter((p) => p.id === id))
  if (!figures.length) return null
  return (
    <section className="wrap">
      <div className="row spread sectionHead">
        <h2>Recently viewed</h2>
        <button
          type="button"
          onClick={() => {
            setIds([])
            try {
              localStorage.removeItem('hoa-recent')
            } catch {}
          }}
        >
          Clear history
        </button>
      </div>
      <Grid items={figures} />
    </section>
  )
}

export function Home() {
  const { products } = useShop()
  const [squad, feature] = useState<Draft>()
  useEffect(() => {
    function restore() {
      try {
        const hash = localStorage.getItem(homeKey)
        if (!hash) {
          feature(undefined)
          return
        }
        const draft = draftFor(products, hash)
        feature(draft.cast.length === 3 && code(draft) === hash ? draft : undefined)
      } catch {}
    }
    restore()
    window.addEventListener('pageshow', restore)
    window.addEventListener('storage', restore)
    return () => {
      window.removeEventListener('pageshow', restore)
      window.removeEventListener('storage', restore)
    }
  }, [products])
  const defaults = ['itachi', 'luffy', 'gojo'].flatMap((id) =>
    products.filter((p) => p.id === id && p.banner && !p.film),
  )
  const list = [...products.filter((p) => p.film && p.featured), ...defaults].slice(0, 5)
  if (!list.length)
    list.push(...products.slice(0, 3).map((p) => ({ ...p, film: null, banner: null })))
  return (
    <>
      {list.length > 0 && (
        <Hero
          key={squad ? code(squad) : 'default'}
          list={squad?.cast || list}
          squad={squad}
          reset={() => {
            feature(undefined)
            try {
              localStorage.removeItem(homeKey)
            } catch {}
          }}
        />
      )}
      <section className="wrap arrivals" id="arrivals">
        <div className="row spread sectionHead">
          <h2>New arrivals</h2>
          <a className="row more" href="/shop">
            View all <ArrowUpRight size={18} />
          </a>
        </div>
        <Grid items={products.slice(0, 4)} />
      </section>
      <FanDiscovery products={products} />
      <RecentlyViewed />
      <section className="wrap feature">
        <div className="label">
          <i />
          From Meerut, India
        </div>
        <h2>Inside the house</h2>
        <p>Follow Hardik on Instagram for close-ups and new arrivals.</p>
        <a href={social} className="outline">
          Explore on Instagram <ArrowUpRight size={17} />
        </a>
      </section>
    </>
  )
}
export function Catalog({ query }: { query: Record<string, string> }) {
  const { products } = useShop()
  const [search, setSearch] = useState(String(query.q || '')),
    [series, setSeries] = useState(String(query.series || '')),
    [sort, setSort] = useState('new'),
    [stock, setStock] = useState(false),
    [film, setFilm] = useState<Product>()
  const items = products.filter(
    (p) =>
      (!series || series === p.series) &&
      (!stock || p.stock > 0) &&
      (p.name + ' ' + p.series).toLowerCase().includes(search.trim().toLowerCase()),
  )
  const seriesFilms = series ? products.filter((p) => p.series === series && p.film) : []
  if (sort !== 'new') items.sort((a, b) => (a.price - b.price) * (sort === 'high' ? -1 : 1))
  function update(s: string, q: string) {
    const url = new URL(location.href)
    url.search = ''
    if (s) url.searchParams.set('series', s)
    if (q) url.searchParams.set('q', q)
    history.replaceState(null, '', url)
    setSearch(q)
    setSeries(s)
  }
  return (
    <section className="wrap">
      <h1>{series || 'All figures'}</h1>
      <div className="filters row">
        <label className="search">
          <Search size={19} />
          <input
            type="search"
            placeholder="Search figures or series"
            aria-label="Search figures"
            value={search}
            onChange={(e) => update(series, e.target.value)}
          />
        </label>
        <select aria-label="Series" value={series} onChange={(e) => update(e.target.value, search)}>
          <option value="">All series</option>
          {Array.from(new Set(products.map((p) => p.series))).map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
        <select aria-label="Sort" value={sort} onChange={(e) => setSort(e.target.value)}>
          <option value="new">Newest</option>
          <option value="low">Price ↑</option>
          <option value="high">Price ↓</option>
        </select>
        <label className="row">
          <input type="checkbox" checked={stock} onChange={(e) => setStock(e.target.checked)} /> In
          stock
        </label>
      </div>
      {!!seriesFilms.length && (
        <section className="box stack series-films">
          <h2>Studio films</h2>
          <div className="view-actions">
            {seriesFilms.map((p) => (
              <button className="outline" type="button" key={p.id} onClick={() => setFilm(p)}>
                <Film size={17} /> {p.name}
              </button>
            ))}
          </div>
        </section>
      )}
      {film?.film && (
        <Modal title={film.name + ' · Studio film'} wide close={() => setFilm(undefined)}>
          <video
            className="series-film"
            controls
            muted
            playsInline
            preload="metadata"
            poster={film.image}
            src={assetUrl(film.film)}
            aria-label={film.name + ' studio film'}
          />
        </Modal>
      )}
      <div role="status" className="count">
        {items.length} figures
      </div>
      {items.length ? (
        <Grid items={items} />
      ) : (
        <Empty
          title="No matching figures"
          body="Try a different name or browse the whole collection."
        />
      )}
    </section>
  )
}
function FigureComparison({
  figure,
  height,
  products,
}: {
  figure: Product
  height: number
  products: Product[]
}) {
  const [selection, select] = useState('')
  const other = products.find((p) => p.id === selection && p.id !== figure.id)
  return (
    <details className="box figure-comparison">
      <summary>Compare figures</summary>
      <label>
        Choose another figure
        <select value={selection} onChange={(e) => select(e.target.value)}>
          <option value="">Select a figure</option>
          {products
            .filter((p) => p.id !== figure.id)
            .map((p) => (
              <option value={p.id} key={p.id}>
                {p.name}
              </option>
            ))}
        </select>
      </label>
      {other && (
        <div className="comparison-pair">
          {[{ ...figure, height }, other].map((p) => (
            <div key={p.id}>
              <img src={p.image} alt={p.name} loading="lazy" />
              <a href={link(p)}>{p.name}</a>
              <span>
                {p.height} cm · {money(p.price)}
              </span>
              <small>{p.series}</small>
            </div>
          ))}
        </div>
      )}
    </details>
  )
}

export function Figure({ p }: { p: Product }) {
  const { products, add, notice, exhibit, release } = useShop()
  const [qty, set] = useState(1)
  useEffect(() => {
    try {
      const saved: unknown = JSON.parse(localStorage.getItem('hoa-recent') ?? '[]')
      localStorage.setItem(
        'hoa-recent',
        JSON.stringify(
          [
            p.id,
            ...(Array.isArray(saved)
              ? saved.filter((id) => typeof id === 'string' && id !== p.id)
              : []),
          ].slice(0, 8),
        ),
      )
    } catch {}
  }, [p.id])
  useEffect(() => {
    if (
      navigator.doNotTrack === '1' ||
      (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl
    )
      return
    let timer: number
    function record() {
      clearTimeout(timer)
      if (document.visibilityState !== 'visible') return
      timer = window.setTimeout(() => {
        try {
          const key = 'hoa-view-' + p.id
          const last = JSON.parse(sessionStorage.getItem(key) || 'null')
          if (last?.sent && last.until > Date.now()) return
          const receipt =
            last?.until > Date.now()
              ? last
              : { ticket: crypto.randomUUID(), until: Date.now() + 1800000 }
          sessionStorage.setItem(key, JSON.stringify(receipt))
          api('figure-view', { id: p.id, ticket: receipt.ticket })
            .then(() => {
              sessionStorage.setItem(key, JSON.stringify({ ...receipt, sent: true }))
            })
            .catch(() => {})
        } catch {}
      }, 1200)
    }
    record()
    document.addEventListener('visibilitychange', record)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', record)
    }
  }, [p.id])
  const height = exhibit?.measurements.height ?? p.height
  const available = release ? (release.authorized ? release.available : 0) : p.stock
  const purchasable = { ...p, stock: available }
  const seriesTint = p.series.includes('Naruto')
    ? '#f45c39'
    : p.series.includes('Kaisen')
      ? '#a48de9'
      : p.series.includes('One Piece')
        ? '#ffa44a'
        : '#79b6e9'
  return (
    <div className="wrap">
      <div className="crumb">
        <a href="/shop">Shop</a> / <a href={seriesLink(p.series)}>{p.series}</a> / {p.name}
      </div>
      <section
        className="detail cinematic-exhibit"
        style={{ '--exhibit-accent': exhibit?.accent ?? seriesTint } as ExhibitTint}
      >
        <ExhibitStage p={p} exhibit={exhibit} />
        <div className="spec">
          <div className="label">
            <i />
            {p.series}
          </div>
          <h1 className="exhibit-name">{p.name}</h1>
          {exhibit?.lettering && (
            <p className="exhibit-lettering" lang="ja">
              {exhibit.lettering}
            </p>
          )}
          <div className="row spread">
            <b className="price">{money(p.price)}</b>
            <span className="stock">
              {release?.state === 'cancelled'
                ? 'Release cancelled'
                : release?.state === 'postponed'
                  ? 'Release postponed'
                  : release?.state === 'closed'
                    ? 'Release closed'
                    : release && !release.authorized
                      ? release.upcoming || release.state === 'draft'
                        ? 'Scheduled release'
                        : 'Sign in to purchase'
                      : available
                        ? release?.dispatch
                          ? 'Preorder available'
                          : 'In stock'
                        : release
                          ? 'No allocation available'
                          : 'Sold out'}
            </span>
          </div>
          <p className="story">{p.description}</p>
          <div className="row spread dimensions">
            <strong>{height} cm · Display figure</strong>
            <button
              aria-label="Copy product link"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(location.href)
                  notice('Link copied')
                } catch {
                  notice('Copy the link from your address bar')
                }
              }}
            >
              <Share2 size={19} />
            </button>
          </div>
          {release && (
            <div className="box stack">
              {release.state !== 'draft' && <a href={'/drops/' + release.id}>Collector Drop ↗</a>}
              {!release.member && <a href="/account">Sign in to access this release</a>}
              {release.authorized && release.dispatch && (
                <p>
                  Expected dispatch{' '}
                  {new Intl.DateTimeFormat('en-IN', {
                    dateStyle: 'medium',
                    timeZone: 'Asia/Kolkata',
                  }).format(new Date(release.dispatch))}
                  . {release.terms}
                </p>
              )}
            </div>
          )}
          {!!exhibit?.variants?.length && (
            <label className="variant-select">
              Figure variant
              <select value={p.id} onChange={(e) => location.assign('/figure/' + e.target.value)}>
                <option value={p.id}>{p.name}</option>
                {products
                  .filter((v) => exhibit.variants?.includes(v.id))
                  .map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name} · {money(v.price)}
                    </option>
                  ))}
              </select>
            </label>
          )}
          <div className="buy">
            <div className="row">
              <Counter value={qty} set={set} max={available} />
              <button
                className="primary"
                disabled={!available}
                onClick={() => add(purchasable, qty)}
              >
                <ShoppingBag size={18} />
                Add to bag
              </button>
              <Save p={p} />
            </div>
            <button
              disabled={!available}
              className="outline"
              onClick={() => add(purchasable, qty, true)}
            >
              Buy now <ArrowRight size={18} />
            </button>
          </div>
          {products.length >= 3 && (
            <a className="cast-figure row" href={'/studio#cast=' + encodeURIComponent(p.id)}>
              <Clapperboard size={18} /> Make a squad intro <ArrowUpRight size={16} />
            </a>
          )}
          <details>
            <summary>
              <Truck size={18} /> Delivery & returns
            </summary>
            <p>
              Check delivery at checkout for a shipping estimate. This preview simulates delivery
              and returns. <a href="/help">Learn more</a>
            </p>
          </details>
          <details>
            <summary>
              <Package size={18} /> Display & care
            </summary>
            <p>
              Place on a stable shelf out of direct sunlight. Use a soft, dry brush around delicate
              sculpted details.
            </p>
          </details>
        </div>
      </section>
      <SizeGuide height={height} name={p.name} />
      {exhibit &&
        (exhibit.measurements.material ||
          exhibit.measurements.width ||
          exhibit.measurements.depth) && (
          <dl className="spec-list box">
            {exhibit.measurements.material && (
              <>
                <dt>Materials</dt>
                <dd>{exhibit.measurements.material}</dd>
              </>
            )}
            {exhibit.measurements.width && (
              <>
                <dt>Width</dt>
                <dd>{exhibit.measurements.width} cm</dd>
              </>
            )}
            {exhibit.measurements.depth && (
              <>
                <dt>Depth</dt>
                <dd>{exhibit.measurements.depth} cm</dd>
              </>
            )}
          </dl>
        )}
      <FigureComparison figure={p} height={height} products={products} />
      <ExhibitStory exhibit={exhibit} />
      <h2 className="sectionHead">More to explore</h2>
      <Grid
        items={products
          .filter((i) => i.id !== p.id)
          .sort((a, b) => Number(b.series === p.series) - Number(a.series === p.series))
          .slice(0, 4)}
      />
    </div>
  )
}
