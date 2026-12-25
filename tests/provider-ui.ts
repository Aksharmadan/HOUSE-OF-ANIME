import { chromium } from 'playwright'
import { createHmac } from 'node:crypto'
import assert from 'node:assert/strict'
import fs from 'node:fs'
async function main() {
  const browser = await chromium.launch({ channel: 'chrome' })
  const page = await browser.newPage({
    baseURL: 'http://127.0.0.1:3412',
    viewport: { width: 390, height: 844 },
  })
  page.setDefaultTimeout(6000)
  const log: string[] = []
  page.on('pageerror', (e) => log.push(e.name))
  await page.exposeFunction('fixtureSignature', (value: string) =>
    createHmac('sha256', 'fixture-secret-local-only').update(value).digest('hex'),
  )
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url())
    if (url.hostname === '127.0.0.1') return route.continue()
    if (url.href === 'https://checkout.razorpay.com/v1/checkout.js')
      return route.fulfill({
        contentType: 'application/javascript',
        body: `window.Razorpay=class{constructor(options){this.options=options}async open(){
 const {order_id,amount,key,handler}=this.options
 if(amount!==407955||key!=='rzp_test_LocalFixture')throw Error('Checkout configuration')
 if(!sessionStorage.getItem('dismissed')){sessionStorage.setItem('dismissed',order_id);this.options.modal.ondismiss();return}
 if(sessionStorage.getItem('dismissed')!==order_id)throw Error('Provider order changed')
 const id=order_id.replace('order_','pay_')
 const signature=await window.fixtureSignature(order_id+'|'+id)
 handler({razorpay_order_id:order_id,razorpay_payment_id:id,razorpay_signature:signature})
 }}`,
      })
    return route.abort()
  })
  try {
    await page.goto('/figure/itachi')
    await page.getByText('Buy now').click()
    await page.waitForURL('**/checkout')
    await page.getByRole('button', { name: 'Check delivery' }).waitFor()
    for (const [name, value] of Object.entries({
      name: 'Aki Test',
      email: 'aki@example.test',
      street: '15 Sample Street',
      phone: '9000000000',
      city: 'Meerut',
      state: 'Uttar Pradesh',
      pin: '250001',
    }))
      await page.locator('form [name="' + name + '"]').fill(value)
    await page.getByRole('button', { name: 'Check delivery' }).click()
    await page.getByText(/Fixture Courier/).waitFor()
    await page.getByText('Razorpay test mode').waitFor()
    fs.mkdirSync('docs/provider-evidence', { recursive: true })
    await page.screenshot({ path: 'docs/provider-evidence/checkout.jpg', fullPage: true })
    await page.getByRole('button', { name: /Place test order/ }).click()
    await page.waitForURL('**/orders/*')
    const link = page.url()
    await page.getByRole('button', { name: 'Resume test checkout' }).waitFor()
    await page.screenshot({ path: 'docs/provider-evidence/pending.jpg', fullPage: true })
    await page.getByRole('button', { name: 'Resume test checkout' }).click()
    await page.getByText('Order Confirmed', { exact: true }).waitFor()
    await page.getByText('Paid', { exact: true }).waitFor()
    assert.equal(page.url(), link)
    const order_id = 'order_' + link.split('/').pop()!.replaceAll('-', '')
    const raw = JSON.stringify({
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            order_id,
            id: order_id.replace('order_', 'pay_'),
            currency: 'INR',
            amount: 407955,
            status: 'captured',
            captured: true,
          },
        },
      },
    })
    const post = (route: string, headers: Record<string, string>, data: string) =>
      page.request.post('/api/webhooks/' + route, { headers, data })
    const headers = {
      'x-razorpay-signature': createHmac('sha256', 'local-only-webhook-credential')
        .update(raw)
        .digest('hex'),
      'x-razorpay-event-id': order_id,
    }
    assert.equal((await post('razorpay', headers, raw + ' ')).status(), 401)
    for (const result of ['accepted', 'duplicate'])
      assert.deepEqual(await (await post('razorpay', headers, raw)).json(), { result })
    const payload = JSON.stringify({ awb: '123456' })
    assert.equal((await post('shiprocket', {}, payload)).status(), 401)
    assert.deepEqual(
      await (
        await post('shiprocket', { 'x-api-key': 'test-carrier-webhook-fixture' }, payload)
      ).json(),
      { result: 'probe' },
    )
    console.log(
      'PASS dismiss and resume same order, signed Razorpay HTTP webhook and duplicate, changed body rejected, Shiprocket HTTP probe and missing token rejected',
    )
    assert.deepEqual(log, [])
    await page.screenshot({ path: 'docs/provider-evidence/confirmed.jpg', fullPage: true })
    console.log(
      'PASS Chrome mobile checkout with synthetic Shiprocket courier rate, intercepted Razorpay script, signed callback and server capture lookup. No provider network.',
    )
  } finally {
    await browser.close()
  }
}
main()
