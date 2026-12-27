'use client'
import { Collector } from './collector'
import { clear, complete } from './payment'
import { useEffect, useState, useRef, type FormEvent } from 'react'
import {
  ArrowRight,
  Check,
  ChevronRight,
  Package,
  LockKeyhole,
  Trash2,
  Truck,
  Heart,
} from 'lucide-react'
import { api, message, Counter, Empty, Grid, useShop } from './ui'
import { type Quote, type Order, link, money } from '../lib/types'
export function Bag({ drawer = false }: { drawer?: boolean }) {
  const { bag, products, setQty, carrierRates } = useShop()
  if (!bag.length)
    return <Empty title="Your bag is empty" body="Add a figure to start your collection." />
  let sum = 0,
    blocked = false
  const lines = bag.map((l) => {
    const p = products.find((i) => i.id === l.id)!
    sum += p.price * l.qty
    if (p.stock < l.qty) blocked = true
    return (
      <div key={p.id} className="bagLine">
        <a href={link(p)}>
          <img src={p.image} alt={p.name} />
        </a>
        <div>
          <div className="row spread">
            <a href={link(p)}>{p.name}</a>
            <b>{money(p.price * l.qty)}</b>
          </div>
          <small>{p.series}</small>
          <div className="row spread">
            <Counter value={l.qty} set={(q) => setQty(p.id, q)} max={p.stock} />
            <button aria-label={'Remove ' + p.name} onClick={() => setQty(p.id, 0)}>
              <Trash2 size={18} />
            </button>
          </div>
          {p.stock < l.qty && <p role="alert">Only {p.stock} remaining. Adjust your bag.</p>}
        </div>
      </div>
    )
  })
  return (
    <div className="stack">
      {lines}
      <div className="row spread">
        <strong>Subtotal</strong>
        <b>{money(sum)}</b>
      </div>
      <p>
        {carrierRates
          ? 'Delivery estimated at checkout for one figure'
          : sum >= 300000
            ? 'Standard delivery included'
            : 'Standard delivery ₹99 · Free from ₹3,000'}
      </p>
      {!blocked && (
        <a className="primary" href="/checkout">
          Checkout <ArrowRight />
        </a>
      )}
      {drawer && (
        <a className="outline" href="/bag">
          View bag
        </a>
      )}
    </div>
  )
}
function Summary({ q }: { q: Quote }) {
  return (
    <>
      <div>
        {q.items.map((p) => (
          <div className="row listing" key={p.id}>
            <img src={p.image} alt="" />
            <span>
              {p.name}
              <small>Qty {p.qty}</small>
              {p.preorder && (
                <small>Preorder · Expected dispatch {date(p.preorder.dispatch)}</small>
              )}
            </span>
            <b>{money(p.price * p.qty)}</b>
          </div>
        ))}
      </div>
      <div className="totals stack">
        <div className="row spread">
          Subtotal <span>{money(q.subtotal)}</span>
        </div>
        {q.discount > 0 && (
          <div className="row spread stock">
            {q.coupon}
            <span>− {money(q.discount)}</span>
          </div>
        )}
        <div className="row spread">
          Standard delivery <span>{q.shipping ? money(q.shipping) : 'Free'}</span>
        </div>
        <strong className="row spread">
          Total · INR <b>{money(q.total)}</b>
        </strong>
      </div>
    </>
  )
}
export function Checkout() {
  const { bag, user } = useShop()
  const [quote, set] = useState<Quote>(),
    [error, fail] = useState(''),
    [busy, wait] = useState(false),
    [code, promo] = useState(''),
    [working, submit] = useState(false)
  const lock = useRef(false)
  const [preorderConsent, acceptPreorder] = useState(false)
  const [pin, setPin] = useState(''),
    [carrier, needPin] = useState(false)
  async function refresh(value: string) {
    if (lock.current) return
    lock.current = true
    wait(true)
    fail('')
    try {
      const q = await api('quote', { lines: bag, code: value, address: { pin } })
      if (q.needsPin || q.carrierName) needPin(true)
      if (q.needsPin) {
        set(undefined)
        return
      }
      set(q)
      acceptPreorder(false)
      promo(q.coupon || '')
    } catch (e) {
      fail(message(e))
      set(undefined)
    } finally {
      wait(false)
      lock.current = false
    }
  }
  useEffect(() => {
    if (bag.length) void refresh('')
  }, [bag])
  async function pay(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!quote || lock.current) return
    const address = Object.fromEntries(new FormData(e.currentTarget))
    lock.current = true
    submit(true)
    fail('')
    try {
      const stored = localStorage.getItem('hoa-request') || crypto.randomUUID()
      localStorage.setItem('hoa-request', stored)
      const originalBag = localStorage.getItem('hoa-bag') || ''
      const result = await api('purchase', {
        address,
        lines: bag,
        expected: quote.total,
        code: quote.coupon || '',
        request: stored,
        ...(preorderConsent && { acceptPreorder: true }),
      })
      localStorage.setItem('hoa-original', originalBag)
      localStorage.setItem('hoa-pending', result.id)
      await complete(result)
    } catch (e) {
      if (e instanceof Error && e.name === 'ValidationError') localStorage.removeItem('hoa-request')
      fail(message(e))
      submit(false)
      lock.current = false
    }
  }
  return (
    <section className="wrap">
      <div className="row spread sectionHead">
        <h1>Checkout</h1>
        <a className="more" href="/bag">
          Edit bag
        </a>
      </div>
      {!bag.length ? (
        <Empty title="No figures in your bag" body="Add a figure to check out." />
      ) : (
        <div className="columns checkout">
          <form id="address" onSubmit={pay} className="stack">
            <h2>Contact</h2>
            <label>
              Email
              <input
                name="email"
                type="email"
                required
                autoComplete="email"
                defaultValue={user?.email}
              />
            </label>
            <h2>Deliver to</h2>
            <div className="fields">
              <label>
                Full name
                <input
                  name="name"
                  minLength={2}
                  maxLength={90}
                  required
                  autoComplete="name"
                  defaultValue={user?.name}
                />
              </label>
              <label>
                Mobile (+91)
                <input
                  name="phone"
                  type="tel"
                  pattern="[6-9][0-9]{9}"
                  title="10 digits starting with 6, 7, 8 or 9"
                  maxLength={10}
                  autoComplete="tel-national"
                  required
                />
              </label>
            </div>
            <label>
              House, street and locality
              <input
                name="street"
                minLength={5}
                maxLength={200}
                autoComplete="street-address"
                required
              />
            </label>
            <div className="fields">
              <label>
                City
                <input
                  name="city"
                  autoComplete="address-level2"
                  required
                  minLength={2}
                  maxLength={80}
                />
              </label>
              <label>
                State or territory
                <input
                  name="state"
                  autoComplete="address-level1"
                  required
                  minLength={2}
                  maxLength={80}
                />
              </label>
              <label>
                PIN code
                <input
                  name="pin"
                  value={pin}
                  onChange={(e) => {
                    setPin(e.target.value)
                    if (carrier) set(undefined)
                  }}
                  readOnly={busy || working}
                  autoComplete="postal-code"
                  inputMode="numeric"
                  pattern="[1-9][0-9]{5}"
                  maxLength={6}
                  title="Enter a six-digit Indian PIN"
                  required
                />
              </label>
              <label>
                Country
                <input value="India" readOnly />
              </label>
            </div>
            <p className="row">
              <Truck size={18} />{' '}
              {carrier ? 'Prepaid carrier estimate · One test parcel' : 'Standard delivery · India'}
            </p>
            {carrier && (
              <button
                type="button"
                className="outline"
                disabled={busy || working || !/^[1-9]\d{5}$/.test(pin)}
                onClick={() => refresh(code)}
              >
                Check delivery
              </button>
            )}
          </form>
          <aside className="box stack">
            <h2>Order summary</h2>
            {quote && <Summary q={quote} />}
            {carrier && !quote && <p>Enter your PIN and select Check delivery to see the total.</p>}
            {quote?.carrierName && (
              <p>
                {quote.carrierName} {quote.days && ' · Estimated ' + quote.days + ' days'}
              </p>
            )}
            <form
              className="row promo"
              onSubmit={(e) => {
                e.preventDefault()
                void refresh(quote?.coupon ? '' : code)
              }}
            >
              <input
                aria-label="Discount code"
                placeholder="Discount code"
                value={code}
                disabled={!!quote?.coupon || busy || working}
                onChange={(e) => promo(e.target.value)}
                maxLength={30}
              />
              <button className="outline" disabled={busy || working}>
                {quote?.coupon ? 'Remove' : 'Apply'}
              </button>
            </form>
            <div className="sandbox">
              <strong>
                {quote?.mode === 'razorpay_test' ? 'Razorpay test mode' : 'Sandbox payment'}
              </strong>
              <p>
                Use sample details only. No money will be taken and nothing will ship.{' '}
                {quote?.mode === 'razorpay_test' && 'Use only Razorpay test instruments.'}
              </p>
            </div>
            {error && (
              <div role="alert">
                {error} <a href="/account">Check orders</a>
              </div>
            )}
            {quote?.requiresPreorderConsent && (
              <div className="box stack">
                <strong>Preorder terms</strong>
                {quote.items.flatMap((i) =>
                  i.preorder
                    ? [
                        <p key={i.id}>
                          {i.name} · Expected dispatch {date(i.preorder.dispatch)}.{' '}
                          {i.preorder.terms}
                        </p>,
                      ]
                    : [],
                )}
                <p>
                  The full order total is collected at checkout. This store currently simulates
                  payment.
                </p>
                <label className="row">
                  <input
                    type="checkbox"
                    checked={preorderConsent}
                    onChange={(e) => acceptPreorder(e.target.checked)}
                  />{' '}
                  I accept the preorder terms.
                </label>
              </div>
            )}
            <button
              form="address"
              className="primary"
              disabled={
                busy || !quote || working || (!!quote.requiresPreorderConsent && !preorderConsent)
              }
            >
              <LockKeyhole size={17} />
              {working
                ? 'Placing order…'
                : busy
                  ? 'Updating…'
                  : 'Place test order ' + (quote ? money(quote.total) : '')}
            </button>
          </aside>
        </div>
      )}
    </section>
  )
}
export function Auth({
  owner = false,
  simpleOwnerLogin = false,
}: {
  owner?: boolean
  simpleOwnerLogin?: boolean
}) {
  const [recover, recovery] = useState(false),
    [sent, sentCode] = useState(false)
  const [newUser, register] = useState(false),
    [error, fail] = useState(''),
    [busy, wait] = useState(false)
  // A native GET before hydration would put credentials in the address bar.
  const [ready, setReady] = useState(false)
  useEffect(() => setReady(true), [])
  async function login(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    wait(true)
    fail('')
    try {
      await api(
        owner ? 'owner' : recover ? 'reset' : newUser ? 'register' : 'login',
        Object.fromEntries(new FormData(e.currentTarget)),
      )
      if (recover) {
        recovery(false)
        sentCode(false)
        wait(false)
        fail('Reset request complete. Sign in with your new password.')
        return
      }
      location.reload()
    } catch (e) {
      fail(message(e))
      wait(false)
    }
  }
  return (
    <div className="wrap login">
      <div className="box stack">
        <div className="label">
          <i />
          {owner ? 'Store operations' : 'Collector account'}
        </div>
        <h1>
          {owner
            ? 'Owner sign in'
            : recover
              ? 'Reset password'
              : newUser
                ? 'Join the house'
                : 'Welcome back'}
        </h1>
        <form
          key={recover ? 'reset' : newUser ? 'new' : 'login'}
          method="post"
          className="stack"
          onSubmit={login}
        >
          {newUser && (
            <label>
              First name
              <input autoComplete="given-name" name="name" minLength={2} maxLength={90} required />
            </label>
          )}
          <label>
            Email
            <input
              type="email"
              name="email"
              autoComplete={owner ? 'username' : 'email'}
              defaultValue={owner && simpleOwnerLogin ? 'owner@example.test' : undefined}
              required
            />
          </label>
          <label>
            {recover ? 'New password' : 'Password'}
            <input
              type="password"
              name="password"
              minLength={12}
              maxLength={128}
              autoComplete={newUser || recover ? 'new-password' : 'current-password'}
              required
            />
          </label>
          {owner && !simpleOwnerLogin && (
            <label>
              Authenticator code
              <input
                inputMode="numeric"
                name="code"
                aria-describedby="owner-code-help"
                title="Enter the current six-digit code from your authenticator app"
                autoComplete="one-time-code"
                required
                pattern="[0-9]{6}"
                maxLength={6}
              />
            </label>
          )}
          {(newUser || recover) && (
            <>
              <button
                type="button"
                className="outline"
                disabled={busy}
                onClick={async (e) => {
                  const email = new FormData(e.currentTarget.form!).get('email')
                  wait(true)
                  fail('')
                  try {
                    await api('challenge', { email, purpose: recover ? 'reset' : 'register' })
                    sentCode(true)
                  } catch (e) {
                    fail(message(e))
                  } finally {
                    wait(false)
                  }
                }}
              >
                {sent ? 'Send a new code' : 'Send verification code'}
              </button>
              <label>
                Verification code
                <input
                  name="code"
                  type="text"
                  inputMode="numeric"
                  required
                  autoComplete="one-time-code"
                  pattern="[0-9]{8}"
                  maxLength={8}
                />
              </label>
              {sent && (
                <small role="status">Check the test inbox. Your code expires in 10 minutes.</small>
              )}
            </>
          )}
          {owner && !simpleOwnerLogin ? (
            <small id="owner-code-help">
              Open House of Anime in your authenticator app. Enter the current six-digit code. If
              you already used it, wait for the next code.
            </small>
          ) : owner ? null : (
            <small>Use test credentials of at least 12 characters.</small>
          )}
          {error && <div role="alert">{error}</div>}
          <noscript>Enable JavaScript to sign in.</noscript>
          <button className="primary" disabled={!ready || busy}>
            {recover ? 'Reset password' : newUser ? 'Create account' : 'Sign in'}
            <ArrowRight size={18} />
          </button>
        </form>
        {!owner && (
          <button
            onClick={() => {
              register(!newUser && !recover)
              recovery(false)
              sentCode(false)
              fail('')
            }}
          >
            {newUser || recover ? 'Already a member? Sign in' : 'Create a collector account'}
          </button>
        )}
        {!owner && !newUser && !recover && (
          <button
            onClick={() => {
              recovery(true)
              fail('')
            }}
          >
            Forgot password?
          </button>
        )}
      </div>
    </div>
  )
}
export function Logout() {
  const { notice } = useShop()
  return (
    <button
      className="outline"
      onClick={async () => {
        try {
          await api('logout')
          localStorage.removeItem('hoa-bag')
          localStorage.removeItem('hoa-request')
          localStorage.removeItem('hoa-pending')
          localStorage.removeItem('hoa-original')
          location.reload()
        } catch (e) {
          notice(message(e))
        }
      }}
    >
      Sign out
    </button>
  )
}
export const number = (o: Order) => '#' + o.id.slice(0, 8).toUpperCase()
export const date = (time: string) =>
  new Date(time).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  })
export function History({ orders, admin }: { orders: Order[]; admin?: (o: Order) => void }) {
  return (
    <div>
      {orders.length ? (
        orders.map((o) => {
          const content = (
            <>
              <img src={o.items[0].image} alt="" />
              <span>
                {number(o)}
                <small>{date(o.created)}</small>
              </span>
              <span>
                {o.status}
                <small>{o.payment}</small>
              </span>
              <b>{money(o.total)}</b>
              <ChevronRight size={18} />
            </>
          )
          return admin ? (
            <button className="orderRow" key={o.id} onClick={() => admin(o)}>
              {content}
            </button>
          ) : (
            <a key={o.id} className="orderRow" href={'/orders/' + o.id}>
              {content}
            </a>
          )
        })
      ) : (
        <p>There are no orders here yet.</p>
      )}
    </div>
  )
}
export function Account() {
  const { user, orders, products, saved, collection } = useShop()
  const owned = collection?.figures ?? []
  return (
    <>
      {user ? (
        <section className="wrap stack">
          <div className="welcome">
            <div className="label">
              <i />
              My account
            </div>
            <h1>Hi, {user.name}</h1>
            <div className="row">
              <span>
                <Package /> {owned.reduce((s, p) => s + p.qty, 0)} collected
              </span>
              <a href="/wishlist">
                <Heart /> {saved.length} saved
              </a>
            </div>
            <Logout />
          </div>
          {collection && <Collector data={collection} />}
          <section className="box stack">
            <h2>Order history</h2>
            <History orders={orders} />
            <Claim email={user.email} />
          </section>
          {!!saved.length && (
            <>
              <h2>Wishlist</h2>
              <Grid items={products.filter((p) => saved.includes(p.id))} />
            </>
          )}
        </section>
      ) : (
        <>
          {!!orders.length && (
            <section className="wrap narrow">
              <h1>Guest orders</h1>
              <History orders={orders} />
              <p>
                These orders are linked to this browser session. Verify the same email in your
                account to recover guest purchases.
              </p>
            </section>
          )}
          <Auth />
        </>
      )}
    </>
  )
}
export function OrderBody({ o, owner = false }: { o: Order; owner?: boolean }) {
  const [busy, set] = useState(false),
    [error, fail] = useState(''),
    [confirm, ask] = useState('')
  const [damaged, mark] = useState(false)
  useEffect(() => {
    if (!owner && o.gateway === 'razorpay_test') {
      if (o.payment === 'Paid') clear(o.id)
      else if (o.status !== 'Pending' && localStorage.getItem('hoa-pending') === o.id) {
        localStorage.removeItem('hoa-pending')
        localStorage.removeItem('hoa-original')
        localStorage.removeItem('hoa-request')
      }
    }
  }, [o, owner])
  const actions: Record<string, string[]> = {
    Confirmed: ['Packed', 'Cancelled'],
    Packed: ['Shipped', 'Cancelled'],
    Shipped: ['Delivered'],
    Delivered: ['Returned'],
  }
  const choices = o.payment === 'Review' ? ['Refunded'] : actions[o.status] || []
  const labels: Record<string, string> = {
    Packed: 'Mark packed',
    Shipped: 'Create test shipment',
    Delivered: 'Confirm delivery',
    Returned: 'Inspect return & refund',
    Cancelled: 'Cancel & refund',
    Refunded: 'Refund late payment',
  }
  async function update() {
    set(true)
    try {
      await api('transition', { id: o.id, status: confirm, damaged })
      location.reload()
    } catch (e) {
      fail(message(e))
      set(false)
      ask('')
    }
  }
  return (
    <div className="stack">
      <div className="row spread">
        <strong>{number(o)}</strong>
        <small>{date(o.created)}</small>
      </div>
      <Summary q={o} />
      <div className="row spread">
        <strong>{o.gateway === 'razorpay_test' ? 'Razorpay test' : 'Sandbox payment'}</strong>
        <span>{o.payment}</span>
      </div>
      {o.status === 'Pending' && !owner && o.gateway === 'razorpay_test' && (
        <>
          <p>Payment has not been confirmed. Check the status before paying again.</p>
          <button className="outline" onClick={() => location.reload()}>
            Refresh status
          </button>
          <button
            disabled={busy}
            className="primary"
            onClick={async () => {
              set(true)
              try {
                await complete(await api('resume', { id: o.id }))
              } catch (e) {
                fail(message(e))
                set(false)
              }
            }}
          >
            Resume test checkout
          </button>
        </>
      )}
      {o.return_requested && <p>Return requested · {date(o.return_requested)}</p>}
      {o.quarantine && <p>Returned item held for inspection</p>}
      {!owner && o.status === 'Delivered' && !o.return_requested && (
        <button
          disabled={busy}
          className="outline"
          onClick={async () => {
            set(true)
            try {
              await api('return', { id: o.id })
              location.reload()
            } catch (e) {
              fail(message(e))
              set(false)
            }
          }}
        >
          Request return
        </button>
      )}
      <h3>Delivery to {o.address.name}</h3>
      <p>
        {o.address.street}, {o.address.city}, {o.address.state} {o.address.pin} · India
        <br />
        {o.address.email} · {o.address.phone}
      </p>
      <h3>Order timeline</h3>
      {o.history.map((entry, i) => (
        <div key={i} className="row timeline">
          <Check size={17} />
          {entry.status}
          <small>{date(entry.time)}</small>
        </div>
      ))}
      {o.tracking && <small>Sandbox tracking · {o.tracking}</small>}
      {error && <div role="alert">{error}</div>}
      {confirm ? (
        <div className="sandbox stack">
          <b>
            {labels[confirm]} for {number(o)}?
          </b>
          {confirm === 'Returned' && (
            <label className="row">
              <input type="checkbox" checked={damaged} onChange={(e) => mark(e.target.checked)} />
              Hold damaged items out of stock
            </label>
          )}
          <button disabled={busy} className="primary" onClick={update}>
            Confirm
          </button>
          <button disabled={busy} onClick={() => ask('')}>
            Go back
          </button>
        </div>
      ) : (
        choices
          .filter((s) => owner || s === 'Cancelled')
          .map((s) => (
            <button key={s} className="outline" onClick={() => ask(s)}>
              {labels[s]}
            </button>
          ))
      )}
    </div>
  )
}
export function Orders() {
  const { orders } = useShop(),
    o = orders[0]
  return (
    <section className="wrap narrow">
      <div className="label">
        <i />
        Test order · No charge
      </div>
      <h1>Order {o.status}</h1>
      <div className="box">
        <OrderBody o={o} />
      </div>
      <a href="/account" className="more row">
        Order history <ArrowRight size={18} />
      </a>
    </section>
  )
}
function Claim({ email }: { email: string }) {
  const [status, show] = useState(''),
    [busy, set] = useState(false)
  async function request(code?: string) {
    set(true)
    try {
      if (!code) {
        await api('challenge', { email, purpose: 'claim' })
        show('Check your test inbox for the verification code.')
      } else {
        const result = await api('claim', { email, code })
        if (result.count) location.reload()
        else show('No additional purchases found.')
      }
    } catch (e) {
      show(message(e))
    } finally {
      set(false)
    }
  }
  return (
    <details>
      <summary>Recover guest orders</summary>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          void request(String(new FormData(e.currentTarget).get('code')))
        }}
      >
        <p>Verify {email} to link guest purchases made with that address.</p>
        <button type="button" disabled={busy} className="outline" onClick={() => request()}>
          Send code
        </button>
        <label>
          Verification code
          <input
            name="code"
            required
            pattern="[0-9]{8}"
            autoComplete="one-time-code"
            inputMode="numeric"
          />
        </label>
        <button className="primary" disabled={busy}>
          Link guest orders
        </button>
        <span role="status">{status}</span>
      </form>
    </details>
  )
}
