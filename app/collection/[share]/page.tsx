import { z } from 'zod'
import { notFound } from 'next/navigation'
import { tx } from '../../../lib/db'
import { Brand } from '../../ui'
export const dynamic = 'force-dynamic'
export const metadata = {
  title: 'Shared collection | House of Anime',
  robots: { index: false, follow: false },
}
export default async function Shared({ params }: { params: Promise<{ share: string }> }) {
  const { share } = await params
  if (!z.uuid().safeParse(share).success) notFound()
  const {
    rows: [collection],
  } = await tx((db) => db.query('select * from shared_shelf($1)', [share]))
  if (!collection) notFound()
  const figures = collection.figures as { name: string; series: string; image: string }[]
  return (
    <main className="wrap shared-collection">
      <Brand />
      <header className="collection-heading">
        <p className="label">Shared exhibition</p>
        <h1>{collection.title}</h1>
      </header>
      {!figures.length && <p>This exhibition is empty.</p>}
      <div className="collection-layout" data-view="gallery">
        {figures.map((figure, index) => (
          <figure className="owned-card" key={figure.name + index}>
            <img src={figure.image} alt={figure.name} loading="lazy" />
            <figcaption>
              <small>{figure.series}</small>
              <h2>{figure.name}</h2>
            </figcaption>
          </figure>
        ))}
      </div>
      <a className="outline" href="/shop">
        Explore the catalogue
      </a>
    </main>
  )
}
