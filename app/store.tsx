'use client'
import { useEffect, useState, useRef } from 'react'
import {
  Search,
  UserRound,
  Heart,
  ShoppingBag,
  ChevronDown,
  Menu,
  ArrowUpRight,
  ArrowRight,
} from 'lucide-react'
import { type Data, type Line, type Product, link, money, social } from '../lib/types'
import { BagArrival } from './cinema'
import { Home, Series, Catalog, Figure } from './showroom'
import { StoreContext, Grid, Empty, Modal, Brand, api, message, useShop } from './ui'
import { Bag, Checkout, Account, Orders } from './commerce'
import { DropsPage } from './drops'
import { Admin } from './dashboard'
import dynamic from 'next/dynamic'
const SquadStudio = dynamic(() => import('./squad-studio'))
function Nav() {
  const { bag, saved, open, products } = useShop()
  const [panel, show] = useState(''),
    [q, set] = useState('')
  const n = bag.reduce((sum, l) => sum + l.qty, 0)
  const results = products.filter((p) =>
    (p.name + ' ' + p.series).toLowerCase().includes(q.toLowerCase().trim()),
  )
  const links = (
    <>
      <a href="/shop">Shop all</a>
      <button onClick={() => show('Anime series')}>
        Anime series <ChevronDown size={14} />
      </button>
      <a href="/drops">Collector Drops</a>
      <a href="/#arrivals">New arrivals</a>
      {products.length >= 3 && (
        <a className="studio-link" href="/studio">
          Squad Studio
        </a>
      )}
      <a href="/admin">Owner sign in</a>
    </>
  )
  return (
    <header>
      <div className="row spread top">
        <button aria-label="Menu" className="menu" onClick={() => show('Menu')}>
          <Menu />
        </button>
        <Brand />
        <nav>{links}</nav>
        <div className="tools row">
          <button aria-label="Search" onClick={() => show('Search')}>
            <Search />
          </button>
          <a className="desktop" aria-label="Account" href="/account">
            <UserRound />
          </a>
          <a aria-label="Wishlist" href="/wishlist">
            <Heart />
            {!!saved.length && <i />}
          </a>
          <button aria-label={'Shopping bag, ' + n + ' items'} onClick={() => open('Shopping bag')}>
            <ShoppingBag />
            {!!n && <b>{n}</b>}
          </button>
        </div>
      </div>
      {panel && (
        <Modal key={panel} title={panel} close={() => show('')}>
          {panel === 'Menu' ? (
            <div className="mobileLinks stack">
              {links}
              <a href="/account">My account</a>
              <a href="/help">Shipping & support</a>
            </div>
          ) : panel === 'Search' ? (
            <>
              <form action="/shop" className="search">
                <Search />
                <input
                  name="q"
                  autoFocus
                  type="search"
                  aria-label="Search catalogue"
                  value={q}
                  onChange={(e) => set(e.target.value)}
                  placeholder="Search figures or series"
                />
                <button aria-label="See results">
                  <ArrowRight />
                </button>
              </form>
              {results.map((p) => (
                <a className="listing row" key={p.id} href={link(p)}>
                  <img src={p.image} alt="" />
                  <span>
                    {p.name}
                    <small>{p.series}</small>
                  </span>
                  <b>{money(p.price)}</b>
                </a>
              ))}
              {!results.length && <p>No matches. Try another character or series.</p>}
            </>
          ) : (
            <Series />
          )}
        </Modal>
      )}
    </header>
  )
}
function Info({ story }: { story: boolean }) {
  return (
    <section className="wrap prose">
      <div className="label">
        <i />
        House of Anime
      </div>
      <h1>{story ? 'Our story' : 'Shipping & support'}</h1>
      {story ? (
        <>
          <img src="/art/luffy-wide.webp" alt="Gear Five Luffy" />
          <h2>From Meerut, with care</h2>
          <p>
            Based in Meerut, India, House of Anime brings together figures from the Hidden Leaf to
            the Grand Line. Hardik shares the latest arrivals on Instagram.
          </p>
          <p>
            For a closer look at the figures, packaging and latest releases, visit the shop on
            Instagram.
          </p>
        </>
      ) : (
        <>
          <h2>Preview orders</h2>
          <p>
            This is a private test store. All figures, prices and transactions are examples. Use
            synthetic details only. No money is collected and no parcel will ship.
          </p>
          <h2>Delivery in India</h2>
          <p>
            Checkout shows shipping before payment. In the local simulator it is ₹99 below ₹3,000
            and free on larger orders before discounts. When Shiprocket estimates are enabled, we
            use your PIN to check prepaid delivery for one test parcel.
          </p>
          <h2>Cancellations & returns</h2>
          <p>
            Cancel a confirmed test order from its details before shipment. Request a return from
            the delivered order page. Commercial terms are pending approval.
          </p>
          <h2>Privacy</h2>
          <p>
            Anonymous product view counts are grouped by day. This tab uses a short-lived,
            per-product receipt to avoid duplicate views. Test contact details and purchases are
            stored in the local store database. The shopping bag is saved in this browser. Sign out
            on shared devices and remove items from your bag.
          </p>
        </>
      )}
      <a href={social} className="outline">
        @h.ouse.of.anime <ArrowUpRight />
      </a>
    </section>
  )
}
function useCatalogue(page: string, initial: Data) {
  const [catalogue, setCatalogue] = useState<Pick<Data, 'products' | 'dropSkus'>>({
    products: initial.products,
    dropSkus: initial.dropSkus,
  })
  useEffect(() => {
    if (page !== 'home' && page !== 'shop') return
    let pending = false
    const controller = new AbortController()
    async function refresh() {
      if (document.hidden || pending) return
      pending = true
      try {
        const res = await fetch('/api/catalogue', {
          cache: 'no-cache',
          credentials: 'omit',
          signal: controller.signal,
        })
        if (!res.ok) return
        const next = await res.json()
        setCatalogue((previous) =>
          JSON.stringify(previous) === JSON.stringify(next) ? previous : next,
        )
      } catch {
        // Keep the last good catalogue during a network interruption.
      } finally {
        pending = false
      }
    }
    const timer = setInterval(refresh, 20000)
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('focus', refresh)
    window.addEventListener('online', refresh)
    return () => {
      controller.abort()
      clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
      window.removeEventListener('focus', refresh)
      window.removeEventListener('online', refresh)
    }
  }, [page])
  return catalogue
}
export default function Store({
  data,
  page,
  id,
  query,
}: {
  data: Data
  page: string
  id?: string
  query: Record<string, string>
}) {
  const [arrival, celebrate] = useState<{ p: Product; qty: number }>()
  const [lines, setBag] = useState<Line[]>([]),
    [saved, setSaved] = useState(data.saved),
    [panel, open] = useState(''),
    [toast, setToast] = useState('')
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const lock = useRef(false)
  const { user } = data
  const { products, dropSkus } = useCatalogue(page, data)
  // An open bag must never render a figure withdrawn by the owner.
  const bag = lines.filter((line) => products.some((p) => p.id === line.id))
  function notice(s: string) {
    setToast(s)
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => setToast(''), 3600)
  }
  useEffect(() => {
    try {
      const lines: Line[] = JSON.parse(localStorage.getItem('hoa-bag') || '[]')
      setBag(
        lines.filter(
          (l) =>
            products.some((p) => l.id === p.id) &&
            Number.isInteger(l.qty) &&
            l.qty > 0 &&
            l.qty <= 10,
        ),
      )
      if (!user)
        setSaved(
          JSON.parse(localStorage.getItem('hoa-wishlist') || '[]').filter((i: string) =>
            products.some((p) => p.id === i),
          ),
        )
    } catch {
      notice('Browser storage unavailable')
    }
  }, [products, user])
  function setQty(id: string, qty: number) {
    const lines = qty
      ? [...bag.filter((l) => l.id !== id), { id, qty }]
      : bag.filter((l) => l.id !== id)
    lines.sort((a, b) => bag.findIndex((i) => i.id === a.id) - bag.findIndex((i) => i.id === b.id))
    try {
      localStorage.setItem('hoa-bag', JSON.stringify(lines))
      setBag(lines)
      return true
    } catch {
      notice('Enable browser storage to use the bag.')
      return false
    }
  }
  function add(p: Product, count = 1, buy = false) {
    const qty = (bag.find((l) => l.id === p.id)?.qty || 0) + count
    if (qty > Math.min(10, p.stock)) {
      notice('Limit reached. Check the quantity in your bag.')
      open('Shopping bag')
      return
    }
    if (!setQty(p.id, qty)) return
    if (buy) location.assign('/checkout')
    else {
      celebrate({ p, qty: count })
      open('Shopping bag')
    }
  }
  async function save(id: string) {
    if (lock.current) return
    lock.current = true
    const remove = saved.includes(id),
      list = remove ? saved.filter((i) => i !== id) : [...saved, id]
    try {
      if (user) await api('save', { id, remove })
      else localStorage.setItem('hoa-wishlist', JSON.stringify(list))
      setSaved(list)
      notice(remove ? 'Removed from wishlist' : 'Saved to wishlist')
    } catch (e) {
      notice(message(e))
    } finally {
      lock.current = false
    }
  }
  const favs = products.filter((p) => saved.includes(p.id))
  return (
    <StoreContext.Provider
      value={{ ...data, products, dropSkus, saved, bag, setQty, add, save, notice, open }}
    >
      {page === 'admin' ? (
        <Admin />
      ) : (
        <>
          <a className="skip" href="#content">
            Skip to content
          </a>
          <Nav />
          <main id="content">
            {page === 'home' ? (
              <Home />
            ) : page === 'studio' ? (
              <SquadStudio />
            ) : page === 'shop' ? (
              <Catalog query={query} />
            ) : page === 'drops' ? (
              <DropsPage id={id} />
            ) : page === 'figure' ? (
              <Figure p={products.find((p) => p.id === id)!} />
            ) : page === 'wishlist' ? (
              <section className="wrap">
                <h1>Wishlist</h1>
                {favs.length ? (
                  <Grid items={favs} />
                ) : (
                  <Empty
                    title="Save a favourite"
                    body="Tap the heart on a figure to keep it here."
                  />
                )}
              </section>
            ) : page === 'bag' ? (
              <section className="wrap narrow">
                <h1>Shopping bag</h1>
                <Bag />
              </section>
            ) : page === 'checkout' ? (
              <Checkout />
            ) : page === 'account' ? (
              <Account />
            ) : page === 'orders' ? (
              <Orders />
            ) : (
              <Info story={page === 'about'} />
            )}
          </main>
          <footer>
            <Brand />
            <div className="row">
              <a href="/shop">Shop all</a>
              <a href="/about">Our story</a>
              <a href="/help">Shipping & support</a>
              <a href="/admin">Owner sign in</a>
              <a href={social}>Instagram ↗</a>
            </div>
            <small>India · INR · Store preview</small>
          </footer>
          {panel && (
            <Modal
              title={panel}
              close={() => {
                open('')
                celebrate(undefined)
              }}
            >
              {arrival && bag.some((l) => l.id === arrival.p.id) && <BagArrival {...arrival} />}
              <Bag drawer />
            </Modal>
          )}
        </>
      )}
      <div role="status" className={'toast ' + (toast ? 'on' : '')}>
        {toast}
      </div>
    </StoreContext.Provider>
  )
}
