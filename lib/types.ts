export type Product = {
  id: string
  name: string
  series: string
  height: number
  price: number
  stock: number
  image: string
  banner: string | null
  description: string
  revision: number
  published: boolean
}
export type User = { name: string; email: string; owner: boolean }
export type Line = { id: string; qty: number }
export type Item = Line & Pick<Product, 'name' | 'image' | 'price'>
export type Quote = {
  items: Item[]
  subtotal: number
  shipping: number
  discount: number
  total: number
  mode?: string
  carrierName?: string
  days?: string
  needsPin?: boolean
  coupon: string | null
}
export type Order = Quote & {
  id: string
  created: string
  gateway: string
  return_requested?: string
  quarantine: boolean
  status: string
  payment: string
  tracking: string | null
  history: { status: string; time: string }[]
  address: Record<string, string>
}
export type Data = {
  carrierRates: boolean
  products: Product[]
  user: User | null
  saved: string[]
  orders: Order[]
}
export const money = (value: number) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: value % 100 ? 2 : 0,
  }).format(value / 100)
export const link = (p: { id: string }) => '/figure/' + p.id
export const social = 'https://www.instagram.com/h.ouse.of.anime/'
