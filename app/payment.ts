'use client'
import { api } from './ui'
type Options = { key: string; order_id: string; amount: number; currency: 'INR' }
type Payload = { id: string; checkout?: Options; status?: string }
type Result = { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string }
type Constructor = new (
  options: Options & {
    name: string
    handler: (value: Result) => void
    modal: { ondismiss: () => void }
  },
) => { open: () => void }
declare global {
  interface Window {
    Razorpay?: Constructor
  }
}
async function script() {
  if (window.Razorpay) return window.Razorpay
  await new Promise<void>((resolve, reject) => {
    const s = document.createElement('script')
    s.src = 'https://checkout.razorpay.com/v1/checkout.js'
    s.onload = () => resolve()
    s.onerror = () => reject(Error('Checkout failed to load. Resume from order history.'))
    document.head.append(s)
  })
  if (!window.Razorpay) throw Error('Checkout unavailable. Check your orders.')
  return window.Razorpay as Constructor
}
export async function complete(result: Payload) {
  const { id, checkout } = result
  if (checkout) {
    const Checkout = await script()
    await new Promise<void>((resolve, reject) => {
      const payment = new Checkout({
        ...checkout,
        name: 'House of Anime · Test',
        handler: async (data) => {
          try {
            const verified = await api('confirm', { ...data, id })
            if (verified.status === 'Paid') clear(id)
            resolve()
          } catch {
            reject(Error('Verification is pending. Check your order history before trying again.'))
          }
        },
        modal: { ondismiss: () => resolve() },
      })
      payment.open()
    })
  } else if (!result.status || result.status === 'Confirmed') clear(id)
  location.assign('/orders/' + id)
}
export function clear(id: string) {
  if (localStorage.getItem('hoa-pending') === id) {
    if (localStorage.getItem('hoa-original') === localStorage.getItem('hoa-bag'))
      localStorage.removeItem('hoa-bag')
    localStorage.removeItem('hoa-original')
    localStorage.removeItem('hoa-pending')
    localStorage.removeItem('hoa-request')
  }
}
