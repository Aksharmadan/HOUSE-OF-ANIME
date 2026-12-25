import { z } from 'zod'
import { digest, Problem, tx } from './db'
import { required, send, ProviderError, match } from './transport'
import type { Order } from './types'
const base = 'https://apiv2.shiprocket.in/v1/external/'
const pin = z.string().regex(/^[1-9]\d{5}$/)
const awb = z.string().regex(/^[A-Za-z0-9-]{5,50}$/)
const dimensions = z.coerce.number().min(0.5).max(500)
export function shippingMode() {
  const mode = process.env.SHIPPING_PROVIDER || 'simulator'
  if (!['simulator', 'shiprocket_readonly'].includes(mode))
    throw new Problem('Shipping unavailable.', 503)
  return mode
}
export function parcel() {
  return {
    pickup_location: required('SHIPROCKET_PICKUP_LOCATION'),
    pickup_postcode: pin.parse(required('SHIPROCKET_PICKUP_PIN')),
    length: dimensions.parse(required('SHIPROCKET_LENGTH_CM')),
    breadth: dimensions.parse(required('SHIPROCKET_WIDTH_CM')),
    height: dimensions.parse(required('SHIPROCKET_HEIGHT_CM')),
    weight: z.coerce.number().positive().max(1000).parse(required('SHIPROCKET_WEIGHT_KG')),
  }
}
let token: Promise<string> | undefined,
  expires = 0
async function login() {
  if (!token || Date.now() >= expires) {
    expires = Date.now() + 3600000
    token = send(
      base + 'auth/login',
      {},
      {
        email: z.email().parse(required('SHIPROCKET_API_EMAIL')),
        password: required('SHIPROCKET_API_PASSWORD'),
      },
    )
      .then((r) => z.object({ token: z.string().min(10) }).parse(r).token)
      .catch((e) => {
        token = undefined
        throw e
      })
  }
  return token
}
async function read(path: string) {
  if (shippingMode() !== 'shiprocket_readonly')
    throw new Problem('Carrier lookup is disabled.', 503)
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      return await send(base + path, { Authorization: 'Bearer ' + (await login()) })
    } catch (e) {
      if (!(e instanceof ProviderError) || e.upstream !== 401 || attempt) throw e
      token = undefined
    }
  }
}
export async function track(code: string) {
  const result = z
    .object({
      tracking_data: z.object({
        shipment_status: z.coerce.number().int(),
        shipment_track: z.array(
          z.object({
            awb_code: z.string(),
            current_status: z.string(),
            courier_name: z.string().nullish(),
          }),
        ),
      }),
    })
    .parse(await read('courier/track/awb/' + awb.parse(code)))
  const row = result.tracking_data.shipment_track.find((t) => t.awb_code === code)
  if (!row) throw new Problem('No matching waybill.', 404)
  return {
    awb: code,
    status: result.tracking_data.shipment_status,
    description: row.current_status,
    courier: row.courier_name,
  }
}
const rate = z.object({
  courier_company_id: z.int().positive(),
  courier_name: z.string(),
  estimated_delivery_days: z.coerce.string().optional(),
  rate: z.coerce.number().positive().max(50000),
})
export type Service = {
  pin: string
  cost: number
  courier: string
  company: number
  days?: string
  package: ReturnType<typeof parcel>
}
export async function serviceCheck(input: unknown): Promise<Service | undefined> {
  if (shippingMode() === 'simulator') return
  const data = z
    .object({
      address: z.object({ pin }),
      lines: z.array(z.object({ qty: z.literal(1) })).length(1),
    })
    .safeParse(input)
  if (!data.success)
    throw new Problem('Enter a valid Indian PIN and select one figure for the configured parcel.')
  const pack = parcel()
  const { pickup_location, ...fields } = pack
  const query = new URLSearchParams({ delivery_postcode: data.data.address.pin, cod: '0' })
  for (const [key, val] of Object.entries(fields)) query.set(key, String(val))
  const response = z
    .object({ data: z.object({ available_courier_companies: z.array(z.unknown()) }) })
    .safeParse(await read('courier/serviceability/?' + query))
  const list = response.success ? response.data.data.available_courier_companies : []
  const best = list
    .flatMap((item) => {
      const r = rate.safeParse(item)
      return r.success ? [r.data] : []
    })
    .sort((a, b) => a.rate - b.rate)[0]
  if (!best)
    throw new Problem('No prepaid service confirmed for this PIN. Check your address.', 409)
  return {
    pin: data.data.address.pin,
    cost: Math.round(best.rate * 100),
    courier: best.courier_name,
    company: best.courier_company_id,
    days: best.estimated_delivery_days,
    package: pack,
  }
}
export async function shippingEvent(raw: string, key: string) {
  if (
    shippingMode() !== 'shiprocket_readonly' ||
    !match(key, required('SHIPROCKET_WEBHOOK_TOKEN', 20))
  )
    throw new Problem('Invalid carrier token.', 401)
  const data = z
    .object({
      awb: z.coerce.string().pipe(awb),
      shipment_status_id: z.coerce.number().int().optional(),
    })
    .parse(JSON.parse(raw))
  if (data.awb === '123456') return 'probe'
  if (!data.shipment_status_id) throw new Problem('Missing shipment status.')
  // Live tracking feeds stay isolated from test orders. Store no customer payload.
  return tx(async (db) =>
    (
      await db.query(
        'insert into carrier_events(id,awb,status) values ($1,$2,$3) on conflict do nothing',
        [digest(raw), data.awb, data.shipment_status_id],
      )
    ).rowCount
      ? 'recorded'
      : 'duplicate',
  )
}
// The booking transport is deliberately unavailable to the preview and test payments.
// A future release must supply an approved transport, persisting a checkpoint after each call.
export type ShippingStep = 'create' | 'assign' | 'label' | 'pickup' | 'cancel'
export function shipmentRequest(
  step: ShippingStep,
  o: Order,
  service: Service,
  shipment?: number,
  remoteOrder?: number,
) {
  if (step === 'create') {
    if (o.status !== 'Packed' || o.payment !== 'Paid' || service.pin !== o.address.pin)
      throw new Problem('Check payment, parcel and address.', 409)
    const { pickup_location, length, breadth, height, weight } = service.package
    const [first, ...last] = o.address.name.split(' ')
    return {
      path: 'orders/create/adhoc',
      body: {
        order_id: o.id,
        order_date: new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' }).format(
          new Date(o.created),
        ),
        pickup_location,
        billing_customer_name: first,
        billing_last_name: last.join(' '),
        billing_address: o.address.street,
        billing_city: o.address.city,
        billing_pincode: o.address.pin,
        billing_state: o.address.state,
        billing_country: 'India',
        billing_email: o.address.email,
        billing_phone: o.address.phone,
        shipping_is_billing: true,
        order_items: o.items.map((i) => ({
          name: i.name,
          sku: i.id,
          units: i.qty,
          selling_price: i.price / 100,
        })),
        payment_method: 'Prepaid',
        shipping_charges: o.shipping / 100,
        total_discount: o.discount / 100,
        sub_total: (o.subtotal - o.discount) / 100,
        length,
        breadth,
        height,
        weight,
      },
    }
  }
  if (step === 'cancel')
    return { path: 'orders/cancel', body: { ids: [z.int().positive().parse(remoteOrder)] } }
  const id = z.int().positive().parse(shipment)
  if (step === 'assign')
    return {
      path: 'courier/assign/awb',
      body: { shipment_id: id, courier_id: service.company, is_return: 0 },
    }
  return { path: 'courier/generate/' + step, body: { shipment_id: [id] } }
}
