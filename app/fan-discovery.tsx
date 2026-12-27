'use client'

import { useState } from 'react'
import { ArrowUpRight, Shuffle } from 'lucide-react'
import { palette } from './cinema'
import { link, money, type Product } from '../lib/types'
import { Save } from './ui'

export function FanDiscovery({ products }: { products: Product[] }) {
  const [series, setSeries] = useState('')
  const [budget, setBudget] = useState(0)
  const [index, setIndex] = useState(0)
  const universes = Array.from(new Set(products.map((product) => product.series)))
  const matches = products.filter(
    (product) =>
      product.stock > 0 &&
      (!series || product.series === series) &&
      (!budget || product.price <= budget * 100),
  )
  const figure = matches[index % matches.length]
  if (!universes.length) return null

  return (
    <section className="wrap fan-discovery" aria-labelledby="fan-discovery-title">
      <div className="fan-picker">
        <div className="fan-controls">
          <h2 id="fan-discovery-title">Find your next figure</h2>
          <label>
            Anime series
            <select
              value={series}
              onChange={(event) => {
                setSeries(event.target.value)
                setIndex(0)
              }}
            >
              <option value="">All series</option>
              {universes.map((name) => (
                <option key={name}>{name}</option>
              ))}
            </select>
          </label>
          <label>
            Budget
            <select
              value={budget}
              onChange={(event) => {
                setBudget(Number(event.target.value))
                setIndex(0)
              }}
            >
              <option value={0}>Any price</option>
              {[2500, 3000, 4000, 5000].map((limit) => (
                <option value={limit} key={limit}>
                  Up to {money(limit * 100)}
                </option>
              ))}
            </select>
          </label>
          {matches.length > 1 && (
            <button type="button" className="outline" onClick={() => setIndex(index + 1)}>
              <Shuffle size={17} /> Show another figure
            </button>
          )}
        </div>
        <div className="fan-result" aria-live="polite">
          {figure ? (
            <div className="fan-reveal" key={figure.id} style={palette(figure)}>
              <img src={figure.image} alt={figure.name} loading="lazy" />
              <div className="fan-caption">
                <div>
                  <small>{figure.series}</small>
                  <a href={link(figure)}>
                    {figure.name} <ArrowUpRight size={16} />
                  </a>
                  <b>{money(figure.price)}</b>
                </div>
                <Save p={figure} />
              </div>
            </div>
          ) : (
            <p>No in-stock figures match. Try a different series or budget.</p>
          )}
        </div>
      </div>
      <h2 className="sectionHead">Explore by series</h2>
      <div className="fan-universes">
        {universes.map((name) => {
          const figure = products.find((product) => product.series === name)!
          return (
            <a key={name} href={'/shop?series=' + encodeURIComponent(name)} style={palette(figure)}>
              <img src={figure.banner || figure.image} alt="" loading="lazy" />
              <span>
                {name}
                <ArrowUpRight size={18} />
              </span>
            </a>
          )
        })}
      </div>
    </section>
  )
}
