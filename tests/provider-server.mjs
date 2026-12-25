// Test process only. A hard guard prevents these transport fixtures on the preview database.
if (
  process.env.STORE_ORIGIN !== 'http://127.0.0.1:3412' ||
  !process.env.DATABASE_URL?.endsWith(':55473/hoa_test')
)
  throw Error('Expected isolated test database')
Object.assign(process.env, {
  PAYMENT_PROVIDER: 'razorpay_test',
  RAZORPAY_KEY_ID: 'rzp_test_LocalFixture',
  RAZORPAY_KEY_SECRET: 'fixture-secret-local-only',
  RAZORPAY_WEBHOOK_SECRET: 'local-only-webhook-credential',
  SHIPPING_PROVIDER: 'shiprocket_readonly',
  SHIPROCKET_WEBHOOK_TOKEN: 'test-carrier-webhook-fixture',
  SHIPROCKET_API_EMAIL: 'ops@example.test',
  SHIPROCKET_API_PASSWORD: 'fixture',
  SHIPROCKET_PICKUP_PIN: '250001',
  SHIPROCKET_PICKUP_LOCATION: 'Test',
  SHIPROCKET_LENGTH_CM: '40',
  SHIPROCKET_WIDTH_CM: '22',
  SHIPROCKET_HEIGHT_CM: '20',
  SHIPROCKET_WEIGHT_KG: '1.5',
  MAIL_PROVIDER: 'local',
})
const native = global.fetch
const orders = new Map()
global.fetch = async (input, options = {}) => {
  const url = new URL(typeof input === 'string' ? input : input.url || input)
  if (url.hostname === '127.0.0.1') return native(input, options)
  if (url.href === 'https://apiv2.shiprocket.in/v1/external/auth/login')
    return Response.json({ token: 'mock-carrier-login' })
  if (
    url.hostname === 'apiv2.shiprocket.in' &&
    url.pathname.endsWith('/courier/serviceability/') &&
    options.method === 'GET'
  )
    return Response.json({
      data: {
        available_courier_companies: [
          {
            courier_company_id: 1,
            courier_name: 'Fixture Courier',
            rate: 80.55,
            estimated_delivery_days: '4',
          },
        ],
      },
    })
  if (url.href === 'https://api.razorpay.com/v1/orders' && options.method === 'POST') {
    const data = JSON.parse(options.body)
    const id = 'order_' + data.receipt.replaceAll('-', '')
    orders.set(id, data)
    return Response.json({ ...data, id })
  }
  if (
    url.hostname === 'api.razorpay.com' &&
    url.pathname.startsWith('/v1/payments/pay_') &&
    options.method === 'GET'
  ) {
    const id = url.pathname.split('/').pop()
    const order_id = id.replace('pay_', 'order_')
    const payment = orders.get(order_id)
    return Response.json({
      id,
      order_id,
      amount: payment.amount,
      currency: 'INR',
      status: 'captured',
      captured: true,
    })
  }
  throw Error('Unmocked network request blocked')
}
