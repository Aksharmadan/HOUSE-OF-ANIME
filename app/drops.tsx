'use client'
import { useEffect, useState, type FormEvent } from 'react'
import { ArrowRight, Bell, CalendarClock, ChevronRight, Plus } from 'lucide-react'
import type { Drop } from '../lib/exhibit-types'
import { link } from '../lib/types'
import { uploadAsset } from './media-studio'
import { api, message, useShop } from './ui'

const indianTime = new Intl.DateTimeFormat('en-IN', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Asia/Kolkata',
})
const time = (value: string) => indianTime.format(new Date(value)) + ' IST'
const campaign = (d: Drop) =>
  d.campaignImage ?? d.products.find((p) => p.id === d.campaign)?.image ?? d.products[0]?.image
const cover = (d: Drop) => (campaign(d) ? <img src={campaign(d)} alt="" /> : null)
function phase(d: Drop, now: number) {
  if (d.state === 'cancelled') return 'Cancelled'
  if (d.state === 'postponed') return 'Postponed'
  if (d.state === 'draft') return 'Draft'
  if (Date.parse(d.starts) > now) return 'Upcoming'
  if (d.ends && Date.parse(d.ends) <= now) return 'Closed'
  return d.products.some((p) => p.available > 0) ? 'Live now' : 'Sold out'
}
function clock(ms: number) {
  const s = Math.max(0, Math.ceil(ms / 1000))
  return [Math.floor(s / 86400), Math.floor(s / 3600) % 24, Math.floor(s / 60) % 60, s % 60].map(
    (x) => String(x).padStart(2, '0'),
  )
}
export function DropsPage({ id }: { id?: string }) {
  const { drops = [], serverTime } = useShop()
  const [now, setNow] = useState(serverTime ?? 0)
  useEffect(() => {
    const start = performance.now()
    const tick = () => setNow((serverTime ?? Date.now()) + performance.now() - start)
    tick()
    const timer = setInterval(tick, 1000)
    return () => clearInterval(timer)
  }, [serverTime])
  const d = drops.find((r) => r.id === id)
  return (
    <section className="wrap releases stack">
      {!d ? (
        <>
          <div className="drops-heading">
            <p className="label">
              <CalendarClock size={17} /> Release calendar
            </p>
            <h1>Collector Drops</h1>
            <p>Explore scheduled releases, open editions and past launches.</p>
          </div>
          {drops.length ? (
            <div className="drop-grid">
              {drops.map((drop) => (
                <a className="drop-card" key={drop.id} href={'/drops/' + drop.id}>
                  <div className="drop-cover">{cover(drop)}</div>
                  <div className="drop-card-body">
                    <span className="label">{phase(drop, now)}</span>
                    <h2>{drop.title}</h2>
                    <p>{time(drop.starts)}</p>
                    <span>
                      View release <ArrowRight size={16} />
                    </span>
                  </div>
                </a>
              ))}
            </div>
          ) : (
            <div className="box">
              <h2>No releases scheduled</h2>
              <p>New drops will appear here once the release date is set.</p>
              <a href="/shop" className="outline">
                Explore current figures
              </a>
            </div>
          )}
        </>
      ) : (
        <>
          <a className="crumb" href="/drops">
            Collector Drops <ChevronRight size={14} />
          </a>
          <div className="drop-feature">
            <div className="drop-cover">{cover(d)}</div>
            <div className="drop-feature-body stack">
              <p className="label">{phase(d, now)}</p>
              <h1>{d.title}</h1>
              <p>{d.story}</p>
              <strong>{time(d.starts)}</strong>
              {d.early && d.state === 'published' && now < Date.parse(d.starts) && (
                <p>Eligible early access opens {time(d.early)}.</p>
              )}
              {d.state === 'published' && now < Date.parse(d.starts) && (
                <div className="drop-clock" role="group" aria-label="Time until the public release">
                  {clock(Date.parse(d.starts) - now).map((v, i) => (
                    <span key={i}>
                      <strong>{v}</strong>
                      <small>{['Days', 'Hours', 'Minutes', 'Seconds'][i]}</small>
                    </span>
                  ))}
                </div>
              )}
              {d.dispatch && (
                <div className="box stack">
                  <strong>Preorder · Expected dispatch {time(d.dispatch)}</strong>
                  <p>{d.terms}</p>
                </div>
              )}
              <Waitlist d={d} />
            </div>
          </div>
          <div className="drop-grid drop-products">
            {d.products.map((p) => (
              <article className="drop-card" key={p.id}>
                <div className="drop-cover">
                  <img src={p.image} alt={p.name} loading="lazy" />
                </div>
                <div className="drop-card-body">
                  <small>{p.series}</small>
                  <h2>{p.name}</h2>
                  <p>
                    {p.edition} allocated to this release · Limit {p.cap} per account
                  </p>
                  {phase(d, now) === 'Live now' && <p>{p.available} currently available</p>}
                  <a href={link(p)} className="outline">
                    Inspect figure <ArrowRight size={16} />
                  </a>
                </div>
              </article>
            ))}
          </div>
        </>
      )}
    </section>
  )
}
function Waitlist({ d }: { d: Drop }) {
  const { user, notice } = useShop()
  const [joined, setJoined] = useState(!!d.waiting),
    [busy, wait] = useState(false),
    [error, fail] = useState('')
  const [reminder, setReminder] = useState(d.waiting?.reminders ?? true),
    [restock, setRestock] = useState(d.waiting?.restock ?? false)
  if (d.state === 'cancelled' || d.state === 'draft') return null
  async function update(join: boolean) {
    wait(true)
    fail('')
    try {
      await api('waitlist', { id: d.id, join, reminders: reminder, restock })
      setJoined(join)
      notice(join ? 'Waitlist preferences saved' : 'You left the waitlist')
    } catch (e) {
      fail(message(e))
    } finally {
      wait(false)
    }
  }
  return (
    <div className="waitlist stack">
      <strong>
        <Bell size={17} /> {joined ? 'You’re on the waitlist' : 'Join the waitlist'}
      </strong>
      <p>
        A waitlist place does not reserve stock or grant early access. This demo keeps notifications
        in its test delivery channel.
      </p>
      {user ? (
        <>
          <label className="row">
            <input
              type="checkbox"
              checked={reminder}
              onChange={(e) => setReminder(e.target.checked)}
            />{' '}
            Release reminder
          </label>
          <label className="row">
            <input
              type="checkbox"
              checked={restock}
              onChange={(e) => setRestock(e.target.checked)}
            />{' '}
            Restock alerts
          </label>
          <div className="view-actions">
            <button type="button" className="primary" disabled={busy} onClick={() => update(true)}>
              {joined ? 'Save preferences' : 'Join waitlist'}
            </button>
            {joined && (
              <button
                type="button"
                className="outline"
                disabled={busy}
                onClick={() => update(false)}
              >
                Leave waitlist
              </button>
            )}
          </div>
        </>
      ) : (
        <a className="outline" href="/account">
          Sign in to join
        </a>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  )
}

const istLocal = (v?: string) =>
  v ? new Date(Date.parse(v) + 330 * 60000).toISOString().slice(0, 16) : ''
const fromIst = (v: FormDataEntryValue | null) =>
  v ? new Date(String(v) + '+05:30').toISOString() : undefined
export function DropStudio() {
  const { drops = [], products, notice } = useShop()
  const [current, setCurrent] = useState<Drop>(),
    [open, setOpen] = useState(false),
    [preview, show] = useState(false)
  const [allocation, setAllocation] = useState<{ id: string; edition: number; cap: number }[]>([])
  const [contacts, setContacts] = useState<{
    waitlist: { email: string; reminders: boolean; restock: boolean }[]
    invites: string[]
  }>()
  const [campaignId, setCampaign] = useState(''),
    [campaignImage, setImage] = useState('')
  const [busy, wait] = useState(false),
    [error, fail] = useState(''),
    [body, setBody] = useState({ title: '', story: '' })
  function edit(d?: Drop) {
    setContacts(undefined)
    setCurrent(d)
    setOpen(true)
    setAllocation(d?.products ?? [])
    fail('')
    show(false)
    setBody({ title: d?.title ?? '', story: d?.story ?? '' })
    setCampaign(d?.campaign ?? '')
    setImage(d?.campaignImage ?? '')
  }
  function add() {
    const id = products.find((p) => !allocation.some((x) => x.id === p.id))?.id
    if (id) setAllocation([...allocation, { id, edition: 1, cap: 1 }])
  }
  async function art(file: File) {
    const sku = allocation[0]?.id
    if (!sku) {
      fail('Select a release product first.')
      return
    }
    wait(true)
    fail('')
    try {
      const id = await uploadAsset(sku, 'photo', file)
      setCampaign(id)
      setImage('/exhibit-media/' + id)
      notice('Campaign image added')
    } catch (e) {
      fail(message(e))
    } finally {
      wait(false)
    }
  }
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    wait(true)
    fail('')
    const f = new FormData(e.currentTarget)
    try {
      await api('drop-save', {
        ...body,
        id: current?.id ?? String(f.get('id')).trim(),
        campaign: campaignId || undefined,
        starts: fromIst(f.get('starts')),
        ends: fromIst(f.get('ends')),
        early: fromIst(f.get('early')),
        dispatch: fromIst(f.get('dispatch')),
        terms: String(f.get('terms') ?? ''),
        access: f.get('access'),
        state: f.get('state'),
        products: allocation,
      })
      location.reload()
    } catch (e) {
      fail(message(e))
      wait(false)
    }
  }
  async function loadContacts(email?: string) {
    if (!current) return
    wait(true)
    fail('')
    try {
      setContacts(await api('drop-contacts', { id: current.id, email }))
    } catch (e) {
      fail(message(e))
    } finally {
      wait(false)
    }
  }
  async function invite(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget,
      f = new FormData(form)
    wait(true)
    fail('')
    try {
      await api('drop-invite', {
        id: current?.id,
        email: f.get('email'),
        remove: f.get('operation') === 'remove',
      })
      form.reset()
      notice('Release invitation updated')
    } catch (e) {
      fail(message(e))
    } finally {
      wait(false)
    }
  }
  const displayImage =
    campaignImage ||
    products.find((p) => p.id === campaignId)?.image ||
    products.find((p) => p.id === allocation[0]?.id)?.image
  return (
    <div className="stack drop-studio">
      <div className="view-actions">
        <button type="button" className="primary" onClick={() => edit()}>
          <Plus size={18} /> New drop
        </button>
        <button type="button" className="outline" onClick={() => location.reload()}>
          Refresh release metrics
        </button>
      </div>
      {!drops.length && <p>No drops configured.</p>}
      {drops.map((d) => (
        <article key={d.id} className="box stack">
          <div className="row spread">
            <div>
              <small>
                {d.state} · {time(d.starts)}
              </small>
              <h2>{d.title}</h2>
            </div>
            <button type="button" className="outline" onClick={() => edit(d)}>
              Manage
            </button>
          </div>
          {d.metrics && (
            <div className="drop-metrics">
              <span>
                <b>{d.metrics.waitlist}</b> Waitlisted
              </span>
              <span>
                <b>{d.metrics.eligible}</b> Eligible accounts
              </span>
              <span>
                <b>{d.products.reduce((s, p) => s + p.available, 0)}</b> Available
              </span>
              <span>
                <b>{d.metrics.reserved}</b> Reserved
              </span>
              <span>
                <b>{d.metrics.purchased}</b> Paid units
              </span>
              <span>
                <b>
                  {d.metrics.waitlist
                    ? Math.round((100 * d.metrics.converted) / d.metrics.waitlist) + '%'
                    : '—'}
                </b>{' '}
                Waitlist conversion
              </span>
              <span>
                <b>{d.metrics.failures}</b> Payment exceptions
              </span>
              <span>
                <b>
                  {(Number(d.metrics.revenue) / 100).toLocaleString('en-IN', {
                    style: 'currency',
                    currency: 'INR',
                  })}
                </b>{' '}
                Paid merchandise
              </span>
            </div>
          )}
          {d.state !== 'draft' && <a href={'/drops/' + d.id}>Open release ↗</a>}
        </article>
      ))}
      {open && (
        <section className="box stack">
          <div className="row spread">
            <h2>{current ? 'Manage release' : 'New release'}</h2>
            <button type="button" className="outline" onClick={() => setOpen(false)}>
              Close editor
            </button>
          </div>
          <form key={current?.id ?? 'new'} className="stack" onSubmit={save}>
            {!current && (
              <label>
                URL slug{' '}
                <input
                  name="id"
                  required
                  pattern="[a-z0-9-]{2,64}"
                  placeholder="summer-collection"
                />
              </label>
            )}
            <label>
              Release title{' '}
              <input
                required
                minLength={3}
                maxLength={90}
                value={body.title}
                onChange={(e) => setBody({ ...body, title: e.target.value })}
              />
            </label>
            <label>
              Release story{' '}
              <textarea
                required
                rows={4}
                minLength={3}
                maxLength={1500}
                value={body.story}
                onChange={(e) => setBody({ ...body, story: e.target.value })}
              />
            </label>
            <div className="fields">
              <label>
                Public launch (IST){' '}
                <input
                  name="starts"
                  type="datetime-local"
                  required
                  defaultValue={istLocal(current?.starts)}
                />
              </label>
              <label>
                Release closes (IST){' '}
                <input name="ends" type="datetime-local" defaultValue={istLocal(current?.ends)} />
              </label>
              <label>
                Early access opens (IST){' '}
                <input name="early" type="datetime-local" defaultValue={istLocal(current?.early)} />
              </label>
              <label>
                Early access eligibility{' '}
                <select name="access" defaultValue={current?.access ?? 'invite'}>
                  <option value="invite">Invited accounts</option>
                  <option value="collector">Collectors with delivered orders</option>
                </select>
              </label>
              <label>
                Preorder dispatch (IST){' '}
                <input
                  name="dispatch"
                  type="datetime-local"
                  defaultValue={istLocal(current?.dispatch)}
                />
              </label>
              <label>
                Release state{' '}
                <select name="state" defaultValue={current?.state ?? 'draft'}>
                  {['draft', 'published', 'postponed', 'cancelled'].map((x) => (
                    <option key={x}>{x}</option>
                  ))}
                </select>
              </label>
            </div>
            <label>
              Preorder payment and cancellation terms{' '}
              <textarea name="terms" rows={2} maxLength={500} defaultValue={current?.terms ?? ''} />
            </label>
            <h3>Release allocation</h3>
            {allocation.map((p, i) => (
              <div className="release-allocation" key={i}>
                <label>
                  Figure{' '}
                  <select
                    value={p.id}
                    disabled={!!current?.products.some((old) => old.id === p.id)}
                    onChange={(e) =>
                      setAllocation(
                        allocation.map((x, j) => (i === j ? { ...x, id: e.target.value } : x)),
                      )
                    }
                  >
                    {products.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name}
                        {!v.published ? ' · draft' : ''}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Allocated units{' '}
                  <input
                    type="number"
                    required
                    min={1}
                    max={100000}
                    value={p.edition}
                    onChange={(e) =>
                      setAllocation(
                        allocation.map((x, j) =>
                          i === j ? { ...x, edition: +e.target.value } : x,
                        ),
                      )
                    }
                  />
                </label>
                <label>
                  Limit per account{' '}
                  <input
                    type="number"
                    required
                    min={1}
                    max={10}
                    value={p.cap}
                    onChange={(e) =>
                      setAllocation(
                        allocation.map((x, j) => (i === j ? { ...x, cap: +e.target.value } : x)),
                      )
                    }
                  />
                </label>
                {!current?.products.some((old) => old.id === p.id) && (
                  <button
                    className="outline"
                    type="button"
                    onClick={() => setAllocation(allocation.filter((_, j) => i !== j))}
                  >
                    Remove
                  </button>
                )}
              </div>
            ))}
            <button
              className="outline"
              type="button"
              onClick={add}
              disabled={allocation.length >= Math.min(12, products.length)}
            >
              Add figure
            </button>
            <label>
              Campaign photograph{' '}
              <input
                type="file"
                accept=".jpg,.jpeg,.png,.webp"
                disabled={busy || !allocation.length}
                onChange={(e) => {
                  const f = e.target.files?.[0]
                  if (f) void art(f)
                }}
              />
            </label>
            {campaignImage && (
              <button
                type="button"
                className="outline"
                onClick={() => {
                  setImage('')
                  setCampaign('')
                }}
              >
                Use first product photo
              </button>
            )}
            {error && <p role="alert">{error}</p>}
            <div className="view-actions">
              <button type="button" className="outline" onClick={() => show(!preview)}>
                {preview ? 'Hide campaign preview' : 'Preview campaign'}
              </button>
              <button className="primary" disabled={busy || !allocation.length}>
                Save release
              </button>
            </div>
          </form>
          {preview && (
            <div className="drop-feature">
              <div className="drop-cover">{displayImage && <img src={displayImage} alt="" />}</div>
              <div className="drop-feature-body">
                <p className="label">Campaign preview</p>
                <h2>{body.title || 'Release title'}</h2>
                <p>{body.story}</p>
              </div>
            </div>
          )}
          {current && (
            <div className="stack">
              <button
                className="outline"
                type="button"
                disabled={busy}
                onClick={() => loadContacts()}
              >
                Load waitlist and invitations
              </button>
              {contacts && (
                <>
                  <h3>Waitlist preferences</h3>
                  {contacts.waitlist.length === 0 && <p>No customers on the waitlist.</p>}
                  {contacts.waitlist.map((c) => (
                    <div className="box view-actions" key={c.email}>
                      <span>
                        {c.email} · {c.reminders ? 'Launch reminders ' : ' '}
                        {c.restock ? 'Restock alerts' : ''}
                      </span>
                      <button
                        type="button"
                        className="outline"
                        disabled={busy}
                        onClick={() => loadContacts(c.email)}
                      >
                        Remove subscriber
                      </button>
                    </div>
                  ))}
                  <p>Invited accounts {contacts.invites.join(', ') || '· None'}</p>
                </>
              )}
            </div>
          )}
          {current && (
            <form className="stack" onSubmit={invite}>
              <h3>Early access invitations</h3>
              <label>
                Verified account email <input name="email" type="email" required />
              </label>
              <label>
                Action{' '}
                <select name="operation">
                  <option value="invite">Invite account</option>
                  <option value="remove">Remove invitation</option>
                </select>
              </label>
              <button className="outline" disabled={busy}>
                Save invitation
              </button>
            </form>
          )}
        </section>
      )}
    </div>
  )
}
