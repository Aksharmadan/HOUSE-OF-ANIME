'use client'
import { useState } from 'react'
import {
  ArrowRight,
  ArrowLeft,
  ArrowUpRight,
  Maximize,
  Search,
  ShoppingBag,
  Truck,
  Package,
  Share2,
  ScanLine,
} from 'lucide-react'
import { type Product, link, money, social } from '../lib/types'
import { Grid, Save, Empty, Modal, Counter, useShop, useSwipe } from './ui'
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
function Hero({ list }: { list: Product[] }) {
  const [index, select] = useState(0),
    [show, view] = useState(false)
  const p = list[index],
    step = (n: number) => select((index + n + list.length) % list.length)
  const swipe = useSwipe(step)
  const seal: Record<string, string> = { itachi: 'うちはイタチ', gojo: '五条悟', luffy: 'ルフィ' }
  return (
    <section
      className="hero"
      aria-label="Featured figures"
      aria-roledescription="carousel"
      {...swipe}
    >
      <img
        key={p.id}
        className="heroPhoto"
        fetchPriority="high"
        src={p.banner!}
        alt={p.name + ' portrait'}
      />
      <div className="heroContent" aria-live="polite">
        <div key={p.id} className="reveal">
          <div className="label">
            <i />
            {p.series}
          </div>
          <div className="name">
            <h1>
              {p.name.slice(0, p.name.lastIndexOf(' '))}
              <br />
              {p.name.split(' ').pop()}
            </h1>
            <span lang="ja" aria-hidden>
              {seal[p.id]}
            </span>
          </div>
          <div className="row heroActions">
            <a className="primary" href={link(p)}>
              View figure <ArrowRight size={19} />
            </a>
            <b>{money(p.price)}</b>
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
        <button className="full" onClick={() => view(true)}>
          <ScanLine size={20} />
          Full view
        </button>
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
export function Home() {
  const { products } = useShop()
  const list = ['itachi', 'luffy', 'gojo'].flatMap((id) =>
    products.filter((p) => p.id === id && p.banner),
  )
  return (
    <>
      {list.length > 0 && <Hero list={list} />}
      <section className="wrap arrivals" id="arrivals">
        <div className="row spread sectionHead">
          <h2>New arrivals</h2>
          <a className="row more" href="/shop">
            View all <ArrowUpRight size={18} />
          </a>
        </div>
        <Grid items={products.slice(0, 4)} />
      </section>
      <section className="wrap">
        <h2 className="sectionHead">Shop by series</h2>
        <Series />
      </section>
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
    [stock, setStock] = useState(false)
  const items = products.filter(
    (p) =>
      (!series || series === p.series) &&
      (!stock || p.stock > 0) &&
      (p.name + ' ' + p.series).toLowerCase().includes(search.trim().toLowerCase()),
  )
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
export function Figure({ p }: { p: Product }) {
  const { products, add, notice } = useShop()
  const [qty, set] = useState(1),
    [zoom, view] = useState(false),
    [slide, select] = useState(0)
  const photos = p.banner ? [p.image, p.banner] : [p.image]
  const swipe = useSwipe(() => select((slide + 1) % photos.length))
  return (
    <div className="wrap">
      <div className="crumb">
        <a href="/shop">Shop</a> / <a href={seriesLink(p.series)}>{p.series}</a> / {p.name}
      </div>
      <section className="detail">
        <div {...swipe}>
          <button className="stage" aria-label="Enlarge image" onClick={() => view(true)}>
            <img className="reveal" key={slide} src={photos[slide]} alt={p.name} />
            <Maximize />
          </button>
          {photos.length > 1 && (
            <div className="row thumbs">
              {photos.map((src, i) => (
                <button key={src} aria-pressed={i === slide} onClick={() => select(i)}>
                  <img src={src} alt={i ? 'Campaign portrait' : 'Full figure'} />
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="spec">
          <div className="label">
            <i />
            {p.series}
          </div>
          <h1>{p.name}</h1>
          <div className="row spread">
            <b className="price">{money(p.price)}</b>
            <span className="stock">{p.stock ? 'In stock' : 'Sold out'}</span>
          </div>
          <p className="story">{p.description}</p>
          <div className="row spread dimensions">
            <strong>{p.height} cm · Display figure</strong>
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
          <div className="buy">
            <div className="row">
              <Counter value={qty} set={set} max={p.stock} />
              <button className="primary" disabled={!p.stock} onClick={() => add(p, qty)}>
                <ShoppingBag size={18} />
                Add to bag
              </button>
              <Save p={p} />
            </div>
            <button disabled={!p.stock} className="outline" onClick={() => add(p, qty, true)}>
              Buy now <ArrowRight size={18} />
            </button>
          </div>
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
      {zoom && (
        <Modal title={p.name} wide close={() => view(false)}>
          <Zoom src={photos[slide]} name={p.name} />
        </Modal>
      )}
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
function Zoom({ src, name }: { src: string; name: string }) {
  const [zoom, set] = useState(false)
  return (
    <button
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
