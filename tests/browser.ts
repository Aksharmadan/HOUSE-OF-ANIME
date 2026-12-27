import { inbox } from './mailbox'
import { TOTP } from 'otpauth'
import { chromium, type Page } from 'playwright'
import { AxeBuilder } from '@axe-core/playwright'
import fs from 'node:fs'
import { randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'
const base = 'http://127.0.0.1:3411'
const dir = process.env.REVIEW_DIR || 'docs/evidence'
const widths = [390, 768, 1440, 320, 360, 375, 430, 1024, 1280, 1920]
const summary: object[] = [],
  issues: string[] = []
const address = {
  name: 'Aki Test',
  email: 'aki@example.test',
  street: '15 Sample Street',
  phone: '9000000000',
  city: 'Meerut',
  state: 'Uttar Pradesh',
  pin: '250001',
}
async function main() {
  fs.mkdirSync(dir, { recursive: true })
  const browser = await chromium.launch({ channel: 'chrome' })
  const create = async () => {
    const c = await browser.newContext({
      viewport: { width: 390, height: 844 },
      reducedMotion: 'reduce',
      baseURL: base,
    })
    const page = await c.newPage()
    page.setDefaultTimeout(6000)
    page.on('pageerror', (e) => issues.push(e.message))
    page.on('console', (m) => {
      if (m.type() === 'error' && !m.text().includes('status of 404')) issues.push(m.text())
    })
    return page
  }
  let current: Page | undefined
  async function go(p: Page, path: string) {
    current = p
    const resp = await p.goto(path)
    assert.equal(resp?.status(), path === '/missing' ? 404 : 200, path)
    await p.waitForFunction(() => document.fonts.status === 'loaded')
  }
  async function shot(page: Page, key: string) {
    if (process.env.QUICK) return
    current = page
    console.log('Checking', key)
    const start = Date.now()
    const checks = []
    for (const width of widths) {
      await page.setViewportSize({ width, height: width === 768 ? 1024 : width < 600 ? 844 : 960 })
      await page.evaluate(async () => {
        await document.fonts.ready
        await Promise.all(
          [...document.images].map((img) => {
            img.loading = 'eager'
            return img.decode().catch(() => null)
          }),
        )
        await new Promise(requestAnimationFrame)
      })
      const result = await page.evaluate(() => ({
        overflow: document.documentElement.scrollWidth - window.innerWidth,
        broken: [...document.images].filter((i) => !i.naturalWidth).map((i) => i.src),
        clipped: [...document.querySelectorAll('h1,h2,h3,a,button,label,small,b,strong')]
          .filter((el) => el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 2)
          .map((el) => el.textContent?.slice(0, 45)),
      }))
      if (result.overflow || result.broken.length || result.clipped.length)
        issues.push(JSON.stringify([key, width, result]))
      if ([390, 768, 1440].includes(width)) {
        await page.screenshot({
          path: dir + '/' + key + '-' + width + '.jpg',
          quality: 81,
          fullPage: !(await page.locator('dialog[open]').count()),
          animations: 'disabled',
        })
        if (width === 390 || width === 1440) {
          const axe = await new AxeBuilder({ page })
            .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
            .analyze()
          for (const v of axe.violations)
            issues.push(
              JSON.stringify([
                key,
                width,
                v.id,
                v.nodes.slice(0, 3).map((n) => [n.target, n.failureSummary]),
              ]),
            )
          checks.push({
            width,
            axePasses: axe.passes.length,
            violations: axe.violations.map((v) => v.id),
            needsReview: axe.incomplete.map((v) => v.id),
          })
        }
      }
    }
    await page.setViewportSize({ width: 390, height: 844 })
    summary.push({ key, checks, ms: Date.now() - start })
  }
  const click = (p: Page, name: string) => p.getByRole('button', { name, exact: true }).click()
  const fill = (p: Page, name: string, value: string) =>
    p.locator('form [name="' + name + '"]').fill(value)
  const changed = async (p: Page, fn: () => Promise<unknown>) => {
    await Promise.all([p.waitForEvent('load'), fn()])
  }
  const add = async (p: Page) => {
    await go(p, '/figure/itachi')
    await click(p, 'Add to bag')
    await p.getByRole('dialog').waitFor()
  }
  const form = async (p: Page) => {
    for (const [k, v] of Object.entries(address)) await fill(p, k, v)
  }
  async function pay(p: Page) {
    await form(p)
    await p.getByRole('button', { name: /Place test order/ }).click()
    await p.waitForURL('**/orders/*')
    await p.getByText('Order Confirmed', { exact: true }).waitFor()
    return new URL(p.url()).pathname
  }
  try {
    const guest = await create()
    await go(guest, '/')
    await shot(guest, 'home')
    await click(guest, 'Next figure')
    await shot(guest, 'luffy')
    await click(guest, 'Next figure')
    await shot(guest, 'gojo')
    await click(guest, 'Full view')
    await click(guest, 'Zoom in 2×')
    await click(guest, 'Reset zoom 1×')
    await shot(guest, 'viewer')
    await guest.keyboard.press('Escape')
    await click(guest, 'Search')
    await guest.getByRole('searchbox').fill('kakashi')
    await shot(guest, 'search')
    await click(guest, 'Close')
    await click(guest, 'Menu')
    await click(guest, 'Anime series')
    await shot(guest, 'series')
    await guest.keyboard.press('Escape')
    for (const path of [
      'shop',
      'about',
      'help',
      'wishlist',
      'bag',
      'checkout',
      'account',
      'admin',
      'missing',
    ]) {
      await go(guest, '/' + path)
      await shot(guest, path)
    }
    await go(guest, '/shop')
    await guest.getByLabel('Series', { exact: true }).selectOption('One Piece')
    assert.equal(await guest.locator('article').count(), 2)
    await guest.getByLabel('Search figures', { exact: true }).fill('nothing')
    await shot(guest, 'no-results')
    for (const id of ['itachi', 'luffy', 'gojo', 'kakashi', 'levi', 'zoro', 'naruto', 'goku']) {
      await go(guest, '/figure/' + id)
      await shot(guest, 'figure-' + id)
    }
    await click(guest, 'Save Son Goku')
    await go(guest, '/wishlist')
    await guest.locator('article').waitFor()
    await shot(guest, 'saved')
    await add(guest)
    await shot(guest, 'drawer')
    for (const name of ['Increase quantity', 'Decrease quantity'])
      await guest.getByRole('dialog').getByRole('button', { name }).click()
    await go(guest, '/bag')
    await guest.locator('.bagLine').waitFor()
    await shot(guest, 'filled-bag')
    await go(guest, '/checkout')
    await guest.locator('.totals').waitFor()
    await guest.getByLabel('Discount code').fill('SHELF10')
    await click(guest, 'Apply')
    await guest.getByRole('button', { name: 'Remove', exact: true }).waitFor()
    await guest.evaluate(() => window.scrollTo(0, 0))
    await shot(guest, 'checkout-review')
    const order = await pay(guest)
    await shot(guest, 'receipt')
    await click(guest, 'Cancel & refund')
    await changed(guest, () => click(guest, 'Confirm'))
    await guest.getByText('Refunded').waitFor()
    await shot(guest, 'refund')
    const customer = await create()
    assert.equal((await customer.goto(order))?.status(), 404)
    await go(customer, '/account')
    await click(customer, 'Create a collector account')
    await shot(customer, 'register')
    const email = randomUUID() + '@example.test',
      password = randomUUID()
    await fill(customer, 'name', 'Aki')
    await fill(customer, 'email', email)
    await fill(customer, 'password', password)
    await click(customer, 'Send verification code')
    await customer.getByText(/Check the test inbox/).waitFor()
    await fill(customer, 'code', inbox(email))
    await changed(customer, () => click(customer, 'Create account'))
    await customer.getByText('Hi, Aki').waitFor()
    await go(customer, '/shop')
    await click(customer, 'Save Monkey D. Luffy')
    await customer.getByText('Saved to wishlist').waitFor()
    await add(customer)
    await go(customer, '/checkout')
    await customer.locator('.totals').waitFor()
    const paid = await pay(customer)
    const initial = await browser.newPage({ baseURL: base, javaScriptEnabled: false })
    await initial.goto('/admin')
    const login = initial.locator('form').filter({ has: initial.locator('[name=password]') })
    assert.equal(await login.getAttribute('method'), 'post')
    assert.ok(await login.getByRole('button', { name: 'Sign in' }).isDisabled())
    await initial.close()
    const owner = await create()
    await go(owner, '/admin')
    await fill(owner, 'email', process.env.OWNER_EMAIL!)
    await fill(owner, 'password', process.env.OWNER_PASSWORD!)
    await fill(owner, 'code', new TOTP({ secret: process.env.OWNER_TOTP_SECRET! }).generate())
    await changed(owner, () => click(owner, 'Sign in'))
    await owner.getByRole('heading', { name: 'Overview' }).waitFor()
    await click(owner, 'Check job health')
    await owner.getByText(/0 stock discrepancies/).waitFor()
    await shot(owner, 'overview')
    await click(owner, 'Orders')
    await shot(owner, 'orders')
    const ref = paid.split('/').pop()!.slice(0, 8).toUpperCase()
    for (const action of ['Mark packed', 'Create test shipment', 'Confirm delivery']) {
      if (!(await owner.locator('.orderRow').filter({ hasText: ref }).count()))
        await click(owner, 'Orders')
      await owner.locator('.orderRow').filter({ hasText: ref }).first().click()
      if (action === 'Mark packed') await shot(owner, 'manage-order')
      await click(owner, action)
      await changed(owner, () => click(owner, 'Confirm'))
      await owner.getByRole('heading', { name: 'Overview' }).waitFor()
    }
    await go(customer, '/account')
    await customer.getByText('1 collected').waitFor()
    await shot(customer, 'collection')
    await go(customer, paid)
    await shot(customer, 'tracked')
    await click(owner, 'Inventory')
    await shot(owner, 'inventory')
    await owner.getByRole('button', { name: /Itachi Uchiha/ }).click()
    await shot(owner, 'edit')
    await owner.keyboard.press('Escape')
    await click(owner, 'New figure')
    await shot(owner, 'new')
    await fill(owner, 'name', 'Studio Sample')
    await fill(owner, 'series', 'QA')
    await fill(owner, 'price', '2300')
    await fill(owner, 'stock', '4')
    await fill(owner, 'height', '20')
    await fill(owner, 'description', 'A synthetic test figure')
    await owner.locator('input[type=file]').setInputFiles('public/art/gojo.webp')
    await owner.getByLabel('Published').check()
    await changed(owner, () => click(owner, 'Save figure'))
    await go(customer, '/shop?q=Studio%20Sample')
    await customer.getByText('Studio Sample', { exact: true }).first().waitFor()
    assert.ok(
      await customer
        .locator('article img')
        .first()
        .evaluate(async (el) => {
          await (el as HTMLImageElement).decode()
          return (el as HTMLImageElement).naturalWidth > 0
        }),
    )
    const api = (action: string, extra: object) =>
      customer.request.post(base + '/api/store', {
        headers: { Origin: base },
        data: { action, ...extra },
      })
    assert.equal((await api('edit', {})).status(), 403)
    assert.equal(
      (await api('transition', { id: order.split('/').pop(), status: 'Packed' })).status(),
      404,
    )
    assert.equal(
      (await customer.request.post(base + '/api/store', { data: { action: 'logout' } })).status(),
      403,
    )
    assert.equal((await customer.request.post(base + '/api/webhook', { data: {} })).status(), 401)
    await go(customer, '/account')
    await changed(customer, () => click(customer, 'Sign out'))
    await fill(customer, 'email', email)
    await fill(customer, 'password', password)
    await changed(customer, () => click(customer, 'Sign in'))
    await customer.getByText('1 collected').waitFor()
    console.log('Journeys complete', summary.length, issues.length)
  } catch (e) {
    console.error(e)
    console.error(await current?.locator('body').innerText())
    process.exitCode = 1
  } finally {
    if (!process.env.QUICK)
      fs.writeFileSync(
        dir + '/review.json',
        JSON.stringify({ browser: browser.version(), widths, summary, issues }, null, 2),
      )
    console.log(issues.slice(0, 10))
    if (issues.length) process.exitCode = 1
    await browser.close()
  }
}
main()
