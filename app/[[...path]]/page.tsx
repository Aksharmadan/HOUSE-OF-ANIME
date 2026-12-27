import { cookies } from 'next/headers'
import { notFound } from 'next/navigation'
import { cache } from 'react'
import { read } from '../../lib/db'
import Store from '../store'
export const dynamic = 'force-dynamic'
type Props = { params: Promise<{ path?: string[] }>; searchParams: Promise<Record<string, string>> }
const pages: Record<string, string> = {
  drops: 'Collector Drops',
  studio: 'Squad Studio',
  home: 'Anime figures & collectibles',
  shop: 'Shop all',
  wishlist: 'Wishlist',
  account: 'Collector account',
  checkout: 'Checkout',
  bag: 'Shopping bag',
  orders: 'Order details',
  about: 'Our story',
  admin: 'Store operations',
  help: 'Shipping & support',
}
const dataFor = cache(async (page: string, id?: string) =>
  read((await cookies()).get('hoa')?.value || '', page, id),
)
export async function generateMetadata({ params }: Props) {
  const { path: [page = 'home', id] = [] } = await params
  const p = page === 'figure' ? (await dataFor(page, id)).products.find((p) => p.id === id) : null
  return {
    title: (p?.name ?? pages[page] ?? 'Page unavailable') + ' | House of Anime',
    description:
      p?.description ||
      'Explore anime figures and collectibles from House of Anime in Meerut, India.',
    robots: { index: false, follow: false },
    openGraph: p ? { images: [new URL(p.image, process.env.STORE_ORIGIN).href] } : undefined,
  }
}
export default async function Page({ params, searchParams }: Props) {
  const { path = [] } = await params
  const [page = 'home', id] = path
  if (
    (!Object.hasOwn(pages, page) && page !== 'figure') ||
    path.length > (['figure', 'orders', 'drops'].includes(page) ? 2 : 1)
  )
    notFound()
  const data = await dataFor(page, id)
  if (
    (page === 'figure' && !data.products.some((p) => p.id === id)) ||
    (page === 'drops' && id && !data.drops?.length) ||
    (page === 'orders' && !data.orders.some((o) => o.id === id))
  )
    notFound()
  if (page === 'orders') data.orders = data.orders.filter((o) => o.id === id)
  return <Store key={path.join('/')} page={page} id={id} query={await searchParams} data={data} />
}
