'use client'
import { useState, useEffect, type FormEvent } from 'react'
import {
  ChartNoAxesColumn,
  LayoutDashboard,
  CalendarClock,
  Package,
  ShoppingBag,
  Plus,
  ChevronRight,
  ArrowUpRight,
} from 'lucide-react'
import { api, message, Modal, Brand, useShop } from './ui'
import { ReviewSculpt } from './sculpt'
import { Insights } from './insights'
import { MediaStudio } from './media-studio'
import { DropStudio } from './drops'
import { Auth, History, OrderBody, Logout } from './commerce'
import { type Product, type Order, money, link } from '../lib/types'
function Edit({ p }: { p: Partial<Product> }) {
  const [busy, set] = useState(false),
    [error, fail] = useState('')
  async function update(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy) return
    const action = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null
    const published = action ? action.value === 'publish' : (p.published ?? true)
    set(true)
    const f = new FormData(e.currentTarget),
      file = f.get('photo') as File
    try {
      if (file.size > 2097152) throw Error('Choose an image under 2 MB.')
      const upload = file.size
        ? await new Promise<string>((resolve, reject) => {
            const reader = new FileReader()
            reader.onload = () => resolve(String(reader.result).split(',')[1])
            reader.onerror = reject
            reader.readAsDataURL(file)
          })
        : undefined
      const saved = await api('edit', {
        ...Object.fromEntries(f),
        photo: undefined,
        id: p.id,
        previous: p.stock,
        revision: p.revision,
        price: Math.round(Number(f.get('price')) * 100),
        stock: Number(f.get('stock')),
        height: Number(f.get('height')),
        published,
        upload,
      })
      location.assign('/admin?review=' + encodeURIComponent(saved.id))
    } catch (e) {
      set(false)
      fail(message(e))
    }
  }
  return (
    <form className="stack" onSubmit={update}>
      <label>
        Figure name
        <input name="name" required minLength={2} maxLength={55} defaultValue={p.name} />
      </label>
      <label>
        Anime series
        <input name="series" required minLength={2} maxLength={40} defaultValue={p.series} />
      </label>
      <div className="fields">
        <label>
          Price (₹)
          <input
            name="price"
            type="number"
            min={1}
            max={100000}
            step=".01"
            required
            defaultValue={p.price && p.price / 100}
          />
        </label>
        <label>
          Units available
          <input name="stock" type="number" min={0} max={100000} required defaultValue={p.stock} />
        </label>
        <label>
          Height (cm)
          <input name="height" type="number" required min={1} max={500} defaultValue={p.height} />
        </label>
      </div>
      <label>
        Description
        <textarea
          name="description"
          required
          rows={4}
          minLength={5}
          maxLength={700}
          defaultValue={p.description}
        />
      </label>
      <label>
        {p.image ? 'Replace photo' : 'Product photo'}
        <input type="file" name="photo" accept="image/png,image/jpeg,image/webp" required={!p.id} />
      </label>
      <small>
        PNG, JPEG or WebP · Up to 2 MB. A new photo replaces your previous AI preview. You can
        publish the photo while the 3D preview is queued.
      </small>
      {error && <div role="alert">{error}</div>}
      <small>
        {p.published
          ? 'Changes will be visible to everyone. Move to drafts to hide this figure.'
          : 'Publish to show this figure in Shop all and New arrivals. Save a draft to keep it private.'}
      </small>
      <button className="primary" type="submit" value="publish" disabled={busy}>
        {busy ? 'Saving…' : p.published ? 'Save changes' : 'Publish figure'}
      </button>
      <button className="outline" type="submit" value="draft" disabled={busy}>
        {p.published ? 'Move to drafts' : 'Save as draft'}
      </button>
    </form>
  )
}
export function Admin() {
  const { user, products: catalogue, orders, simpleOwnerLogin, temporaryInventory } = useShop()
  const [statuses, record] = useState<Record<string, Product['generation']>>({})
  const products = catalogue.map((p) =>
    p.sculpt && statuses[p.sculpt] ? { ...p, generation: statuses[p.sculpt] } : p,
  )
  const [page, select] = useState('Overview'),
    [studio, setStudio] = useState<Product>(),
    [item, edit] = useState<Partial<Product>>(),
    [active, open] = useState<Order>(),
    [search, find] = useState('')
  useEffect(() => {
    if (!user?.owner) return
    const url = new URL(location.href)
    const id = url.searchParams.get('review')
    if (!id) return
    const product = catalogue.find((p) => p.id === id)
    if (product) {
      select('Inventory')
      edit(product)
    }
    url.searchParams.delete('review')
    history.replaceState(history.state, '', url)
  }, [catalogue, user])
  if (!user?.owner)
    return (
      <main className="admin">
        <header className="top row">
          <Brand />
        </header>
        <Auth owner simpleOwnerLogin={simpleOwnerLogin} />
      </main>
    )
  const low = products.filter((p) => p.stock < 5 && p.published)
  const rows = orders.filter((o) =>
    (o.id + ' ' + o.address.name + ' ' + o.status + ' ' + o.payment)
      .toLowerCase()
      .includes(search.toLowerCase().replace(/^#/, '')),
  )
  const net = orders.reduce((s, o) => s + (o.payment === 'Paid' ? o.total : 0), 0)
  const stats = [
    ['Net payments', money(net)],
    ['Total orders', orders.length],
    ['Awaiting dispatch', orders.filter((o) => ['Confirmed', 'Packed'].includes(o.status)).length],
    ['Low stock', low.length],
  ]
  const inventory = (list: Product[]) => (
    <div>
      {list.length ? (
        list.map((p) => (
          <button key={p.id} className="orderRow" onClick={() => edit(p)}>
            <img src={p.image} alt="" />
            <span>
              {p.name}
              <small>
                <strong className={p.published ? 'listing-live' : 'listing-draft'}>
                  {p.published ? 'Live' : 'Draft'}
                </strong>
                {' · ' + p.series}
                {p.generation ? ' · 3D ' + p.generation : ''}
              </small>
            </span>
            <span className={p.stock < 5 ? 'warn' : ''}>{p.stock} left</span>
            <b>{money(p.price)}</b>
            <ChevronRight size={16} />
          </button>
        ))
      ) : (
        <p>No matching figures.</p>
      )}
    </div>
  )
  return (
    <main className="admin">
      <header className="row spread top">
        <Brand />
        <div className="row">
          <small>Owner · {user.name}</small>
          <Logout />
        </div>
      </header>
      <div className="workspace">
        <nav>
          {['Overview', 'Orders', 'Inventory', 'Drops', 'Analytics'].map((n, i) => {
            const Icon = [LayoutDashboard, ShoppingBag, Package, CalendarClock, ChartNoAxesColumn][
              i
            ]
            return (
              <button
                key={n}
                aria-pressed={page === n}
                onClick={() => {
                  select(n)
                  find('')
                }}
              >
                <Icon size={18} />
                {n}
              </button>
            )
          })}
          <a href="/">
            Storefront <ArrowUpRight size={16} />
          </a>
        </nav>
        <section className="stack">
          <div className="row spread">
            <h1>{page}</h1>
            {page === 'Inventory' ? (
              <button className="primary" onClick={() => edit({})}>
                <Plus size={17} />
                New figure
              </button>
            ) : (
              <small>{page === 'Analytics' ? 'Simulator · India' : 'Simulator · All time'}</small>
            )}
          </div>
          {page === 'Inventory' && temporaryInventory && (
            <aside className="sandbox">
              Temporary demo storage. New figures and edits will disappear when the server restarts.
              Connect Neon to keep them.
            </aside>
          )}
          {page === 'Overview' ? (
            <>
              <div className="stats">
                {stats.map(([title, value]) => (
                  <div className="box" key={title}>
                    <small>{title}</small>
                    <strong>{value}</strong>
                  </div>
                ))}
              </div>
              <Insights edit={edit} expand={() => select('Analytics')} />
              <div className="box">
                <div className="row spread">
                  <h2>Recent orders</h2>
                  <button onClick={() => select('Orders')}>
                    View all <ChevronRight size={16} />
                  </button>
                </div>
                <History orders={orders.slice(0, 5)} admin={open} />
              </div>
              <div className="box">
                <h2>Low stock</h2>
                {inventory(low)}
              </div>
              <Operations />
            </>
          ) : page === 'Analytics' ? (
            <Insights edit={edit} />
          ) : page === 'Drops' ? (
            <DropStudio />
          ) : (
            <div className="box stack">
              <input
                type="search"
                aria-label={'Search ' + page}
                value={search}
                onChange={(e) => find(e.target.value)}
                placeholder={
                  page === 'Orders' ? 'Order number, customer or status' : 'Figure or series'
                }
              />
              {page === 'Orders' ? (
                <History orders={rows} admin={open} />
              ) : (
                inventory(
                  products.filter((p) =>
                    (p.name + ' ' + p.series).toLowerCase().includes(search.toLowerCase()),
                  ),
                )
              )}
            </div>
          )}
        </section>
      </div>
      {item && (
        <Modal title={item.id ? 'Edit figure' : 'New figure'} close={() => edit(undefined)}>
          {item.id && (
            <div className="listing-state" role="status">
              <img width="52" height="64" alt="" src={item.image} />
              <div>
                <strong>{item.name}</strong>
                {item.published ? (
                  <>
                    <small className="listing-live">Live · Visible to everyone</small>
                    <a href={link({ id: item.id })} target="_blank" rel="noopener">
                      View in store <ArrowUpRight size={16} />
                    </a>
                  </>
                ) : (
                  <small className="listing-draft">
                    Private draft · Choose Publish figure below to make it live.
                  </small>
                )}
              </div>
            </div>
          )}
          {item.id && (
            <button
              type="button"
              className="outline studio-link"
              onClick={() => {
                setStudio(products.find((p) => p.id === item.id))
                edit(undefined)
              }}
            >
              Open media studio
            </button>
          )}
          {item.id && (
            <ReviewSculpt
              p={products.find((p) => p.id === item.id)!}
              onChange={(id, state) => record((prev) => ({ ...prev, [id]: state }))}
            />
          )}
          <Edit p={item} />
        </Modal>
      )}
      {studio && (
        <Modal
          title={studio.name + ' · Media Studio'}
          wide
          studio
          close={() => setStudio(undefined)}
        >
          <MediaStudio p={studio} />
        </Modal>
      )}
      {active && (
        <Modal title="Order details" close={() => open(undefined)}>
          <OrderBody o={active} owner />
        </Modal>
      )}
    </main>
  )
}
function Operations() {
  const [status, show] = useState(''),
    [busy, set] = useState(false)
  async function check(awb?: string) {
    set(true)
    try {
      if (awb) {
        const result = await api('track', { awb })
        show([result.courier, result.awb, result.description].filter(Boolean).join(' · '))
      } else {
        const h = await api('health')
        show(
          h.failed_jobs +
            ' failed jobs · ' +
            h.overdue_jobs +
            ' overdue jobs · ' +
            h.exceptions +
            ' payment exceptions · ' +
            h.stale_holds +
            ' stale holds · ' +
            h.stock_mismatches +
            ' stock discrepancies',
        )
      }
    } catch (e) {
      show(message(e))
    } finally {
      set(false)
    }
  }
  return (
    <div className="box stack">
      <h2>Operations</h2>
      <button className="outline" disabled={busy} onClick={() => check()}>
        Check job health
      </button>
      <details>
        <summary>Shiprocket tracking</summary>
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault()
            void check(String(new FormData(e.currentTarget).get('awb')))
          }}
        >
          <label>
            Existing waybill number
            <input name="awb" required pattern="[A-Za-z0-9\-]{5,50}" />
          </label>
          <button disabled={busy} className="outline">
            Check tracking
          </button>
        </form>
      </details>
      <span role="status">{status}</span>
    </div>
  )
}
