'use client'
import { useState, useEffect } from 'react'
import { ChartNoAxesColumn, RefreshCw, Download } from 'lucide-react'
import { api, message, useShop } from './ui'
import type { Product } from '../lib/types'

type Row = { id: string; views: number; orders: number; units: number }
type Day = Omit<Row, 'id'> & { day: string }
type Report = {
  trend: Day[]
  rows: Row[]
  total: number
  peak: { day: string; orders: number } | null
}
const labels = { views: 'Views', orders: 'Paid orders', units: 'Units sold' }
type Metric = keyof typeof labels
function exportReport(name: string, rows: (string | number)[][]) {
  const quote = (value: string | number) => {
    const plain = String(value).replace(/[\r\n\t]/g, ' ')
    const safe = /^\s*[=+@-]/.test(plain) ? "'" + plain : plain
    return '"' + safe.replaceAll('"', '""') + '"'
  }
  const blob = new Blob(['\uFEFF', rows.map((row) => row.map(quote).join(',')).join('\r\n')], {
    type: 'text/csv;charset=utf-8',
  })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = 'house-of-anime-' + name + '.csv'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}
function Daily({ trend, metric }: { trend: Day[]; metric: Metric }) {
  const [at, point] = useState(trend.length - 1)
  const max = Math.max(1, ...trend.map((r) => r[metric]))
  const date = (day: string) =>
    new Intl.DateTimeFormat('en-IN', {
      day: 'numeric',
      month: 'short',
      timeZone: 'Asia/Kolkata',
    }).format(new Date(day))
  const entry = trend[at]
  return (
    <div className="activity-graph">
      <div className="row spread">
        <strong>Daily {labels[metric].toLowerCase()}</strong>
        <output>
          {date(entry.day)} · {entry[metric].toLocaleString('en-IN')}
        </output>
      </div>
      <div className="plot">
        <div aria-hidden="true" className="bars">
          {trend.map((r, i) => (
            <span
              key={r.day}
              data-active={i === at}
              style={{ height: (100 * r[metric]) / max + '%' }}
            />
          ))}
        </div>
        <input
          aria-label="Inspect daily activity"
          type="range"
          min="0"
          max={trend.length - 1}
          value={at}
          aria-valuetext={entry.day + ', ' + entry[metric] + ' ' + labels[metric]}
          onChange={(e) => point(+e.target.value)}
          onPointerMove={(e) => {
            if (e.pointerType !== 'mouse') return
            const box = e.currentTarget.getBoundingClientRect()
            point(
              Math.max(
                0,
                Math.min(
                  trend.length - 1,
                  Math.floor(((e.clientX - box.left) / box.width) * trend.length),
                ),
              ),
            )
          }}
        />
      </div>
      <div className="row spread">
        <small>{date(trend[0].day)}</small>
        <small>Last {trend.length} days · IST</small>
        <small>{date(trend.at(-1)!.day)}</small>
      </div>
    </div>
  )
}
export function Insights({ edit, expand }: { edit: (p: Product) => void; expand?: () => void }) {
  const { products } = useShop()
  const [days, period] = useState(30),
    [selected, sort] = useState<Metric>('views'),
    [tick, reload] = useState(0)
  const [report, set] = useState<Report>(),
    [error, fail] = useState('')
  useEffect(() => {
    let active = true
    set(undefined)
    fail('')
    api('insights', { days })
      .then((r) => {
        if (active) set(r)
      })
      .catch((e) => {
        if (active) fail(message(e))
      })
    return () => {
      active = false
    }
  }, [days, tick])
  const byId = new Map(products.map((p) => [p.id, p]))
  const ranked = (metric: Metric) =>
    [...(report?.rows ?? [])].filter((r) => byId.has(r.id)).sort((a, b) => b[metric] - a[metric])
  const views = ranked('views')[0],
    orders = ranked('orders')[0]
  const list = ranked(selected)
  const max = list[0]?.[selected] || 1
  const top = (r: Row | undefined, m: Metric) =>
    r?.[m] ? (
      <>
        <strong>{r[m].toLocaleString('en-IN')}</strong>
        {byId.get(r.id)?.name}
      </>
    ) : (
      <span>No data yet</span>
    )
  return (
    <div className="box stack insights">
      <div className="row spread reflow">
        <h2>Product performance</h2>
        {expand ? (
          <button onClick={expand}>
            Full report <ChartNoAxesColumn size={18} />
          </button>
        ) : (
          <div className="row">
            <select
              aria-label="Reporting period"
              value={days}
              onChange={(e) => period(+e.target.value)}
            >
              {[7, 30, 90, 0].map((n) => (
                <option key={n} value={n}>
                  {n ? 'Last ' + n + ' days' : 'All time'}
                </option>
              ))}
            </select>
            <button aria-label="Refresh report" onClick={() => reload(tick + 1)}>
              <RefreshCw size={18} />
            </button>
          </div>
        )}
      </div>
      {error ? (
        <div role="alert">
          {error} <button onClick={() => reload(tick + 1)}>Retry</button>
        </div>
      ) : !report ? (
        <p role="status">Reading store activity…</p>
      ) : (
        <>
          <div className="leaders">
            <div>
              <small>Most viewed</small>
              {top(views, 'views')}
            </div>
            <div>
              <small>Most paid orders</small>
              {top(orders, 'orders')}
            </div>
            <div>
              <small>Peak day · IST</small>
              {report.peak ? (
                <>
                  <strong>{report.peak.orders}</strong>
                  {new Intl.DateTimeFormat('en-IN', {
                    dateStyle: 'medium',
                    timeZone: 'Asia/Kolkata',
                  }).format(new Date(report.peak.day))}
                </>
              ) : (
                <span>No orders yet</span>
              )}
            </div>
            <div>
              <small>Paid orders</small>
              <strong>{report.total}</strong>
              {days ? 'Last ' + days + ' days' : 'All time'}
            </div>
          </div>
          {!expand && (
            <>
              <div className="mode-strip" aria-label="Rank products by" role="group">
                {(Object.keys(labels) as Metric[]).map((m) => (
                  <button key={m} onClick={() => sort(m)} aria-pressed={selected === m}>
                    {labels[m]}
                  </button>
                ))}
              </div>
              <Daily key={days} trend={report.trend} metric={selected} />
              <div className="row spread report-actions">
                <h3>Product ranking</h3>
                <div className="row">
                  <button
                    onClick={() =>
                      exportReport('products-' + (days || 'all') + '-' + report.trend.at(-1)!.day, [
                        [
                          'SKU',
                          'Product',
                          'Series',
                          'Views',
                          'Paid orders',
                          'Units sold',
                          'Current stock',
                        ],
                        ...list.map((r) => {
                          const p = byId.get(r.id)!
                          return [p.id, p.name, p.series, r.views, r.orders, r.units, p.stock]
                        }),
                      ])
                    }
                  >
                    <Download size={15} />
                    Products CSV
                  </button>
                  <button
                    onClick={() =>
                      exportReport(
                        'daily-' + report.trend.length + '-' + report.trend.at(-1)!.day,
                        [
                          ['Date (IST)', 'Views', 'Paid orders', 'Units sold'],
                          ...report.trend.map((r) => [r.day, r.views, r.orders, r.units]),
                        ],
                      )
                    }
                  >
                    <Download size={15} />
                    Daily CSV
                  </button>
                </div>
              </div>
              <div>
                {list.map((r, i) => {
                  const p = byId.get(r.id)!
                  return (
                    <button key={r.id} className="rank-row" onClick={() => edit(p)}>
                      <small>{i + 1}</small>
                      <img src={p.image} alt="" />
                      <span>
                        {p.name}
                        <small>
                          {r.views} {r.views === 1 ? 'view' : 'views'} · {r.orders} paid{' '}
                          {r.orders === 1 ? 'order' : 'orders'} · {r.units}{' '}
                          {r.units === 1 ? 'unit' : 'units'}
                          {!p.published ? ' · Archived' : ''}
                        </small>
                        <i style={{ width: (100 * r[selected]) / max + '%' }} />
                      </span>
                      <b>{r[selected].toLocaleString('en-IN')}</b>
                    </button>
                  )
                })}
              </div>
              <small>
                Views start when tracking is installed. Each visible figure page counts after 1.2
                seconds, once per tab and product every 30 minutes. Owner visits and privacy
                opt-outs are excluded. Views are estimates.
              </small>
              <small>
                Orders use the date placed in India. Refunded, cancelled, returned and held orders
                are excluded. An order containing several figures counts once for each product and
                once in the store total. Ties show the first figure alphabetically or the latest
                peak day.
              </small>
            </>
          )}
        </>
      )}
    </div>
  )
}
