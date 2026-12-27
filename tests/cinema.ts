import { readFileSync } from 'node:fs'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'
import { chromium, type Page } from 'playwright'
import { TOTP } from 'otpauth'
import { AxeBuilder } from '@axe-core/playwright'
import { mkdirSync } from 'node:fs'
const baseURL = 'http://127.0.0.1:3411'
const dir = '.local/cinema-checks'
const click = (p: Page, name: string) => p.getByRole('button', { name, exact: true }).click()
async function run() {
  mkdirSync(dir, { recursive: true })
  const browser = await chromium.launch({
    channel: 'chrome',
    args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
  })
  const errors: string[] = []
  try {
    const guest = await browser.newPage({
      baseURL,
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    })
    const context = await browser.newContext({
      baseURL,
      viewport: { width: 1440, height: 960 },
      reducedMotion: 'reduce',
    })
    const owner = await context.newPage()
    for (const p of [guest, owner]) p.on('pageerror', (e) => errors.push(e.message))
    await guest.goto('/')
    await guest.waitForFunction(() => Number(document.querySelector('video')?.currentTime) > 0.1)
    await click(guest, 'Pause scene')
    await guest.waitForFunction(() => document.querySelector('video')?.paused)
    await click(guest, 'Play scene')
    await guest.getByRole('link', { name: '3D view', exact: true }).tap()
    await guest.waitForFunction(() => (document.querySelector('model-viewer') as any)?.loaded)
    await guest.screenshot({ path: dir + '/mobile-model.jpg' })
    await click(guest, 'Add to bag')
    await guest.waitForSelector('.arrival-scene video[data-playing]')
    await guest.screenshot({ path: dir + '/mobile-bag.jpg' })
    await click(guest, 'Close')
    await guest.goto('/figure/kakashi')
    await guest.waitForTimeout(1450)
    await guest.reload()
    await guest.waitForTimeout(1400)
    console.log('PASS mobile film controls, 3D deep link and bag animation')
    await owner.goto('/admin')
    for (const [name, value] of Object.entries({
      email: process.env.OWNER_EMAIL!,
      password: process.env.OWNER_PASSWORD!,
      code: new TOTP({ secret: process.env.OWNER_TOTP_SECRET! }).generate(),
    }))
      await owner.locator('input[name="' + name + '"]').fill(value)
    await click(owner, 'Sign in')
    await click(owner, 'Analytics')
    await owner.locator('.rank-row').first().waitFor()
    assert.match(
      await owner.locator('.rank-row').filter({ hasText: 'Kakashi' }).innerText(),
      /1 views?/,
    )
    for (const width of [1440, 390]) {
      await owner.setViewportSize({ width, height: 940 })
      await owner.screenshot({ path: dir + '/analytics-' + width + '.jpg', fullPage: false })
      assert.ok(await owner.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      const results = await new AxeBuilder({ page: owner })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
        .analyze()
      assert.deepEqual(
        results.violations.map((v) => [v.id, v.nodes.map((n) => n.target)]),
        [],
      )
    }
    await owner.getByLabel('Reporting period').selectOption('7')
    await owner.locator('.bars span:nth-child(7):last-child').waitFor()
    await owner.getByLabel('Inspect daily activity').press('Home')
    assert.equal(await owner.getByLabel('Inspect daily activity').inputValue(), '0')
    for (const name of ['Daily CSV', 'Products CSV']) {
      const [download] = await Promise.all([owner.waitForEvent('download'), click(owner, name)])
      const csv = readFileSync(await download.path(), 'utf8')
      assert.ok(!csv.includes('@'))
      if (name === 'Daily CSV') assert.equal(csv.split('\r\n').length, 8)
      else assert.match(csv, /Kakashi Hatake/)
    }
    console.log('PASS daily chart and aggregate CSV downloads')
    console.log('PASS deduplicated analytics and desktop/mobile axe checks')
    await owner.setViewportSize({ width: 1240, height: 930 })
    await click(owner, 'Inventory')
    await click(owner, 'New figure')
    const title = 'Reconstruction ' + randomUUID().slice(0, 6)
    for (const [name, value] of Object.entries({
      name: title,
      series: 'QA only',
      price: '1700',
      stock: '4',
      height: '26',
      description: 'Synthetic inventory verification',
    }))
      await owner.locator('dialog [name="' + name + '"]').fill(value)
    await owner.locator('[name=published]').check()
    await owner.locator('input[name=photo]').setInputFiles('public/art/kakashi.webp')
    await Promise.all([owner.waitForEvent('load'), click(owner, 'Save figure')])
    await guest.goto('/shop')
    const href = await guest
      .locator('article a')
      .filter({ hasText: title })
      .first()
      .getAttribute('href')
    const id = href?.split('/').pop()
    assert.ok(id)
    await owner.getByRole('heading', { name: 'Edit figure' }).waitFor()
    await owner.getByText(/Queued for/).waitFor()
    console.log('Running local photo reconstruction on test inventory')
    await promisify(execFile)(
      process.execPath,
      ['--env-file=.env.local', '--import', 'tsx', 'scripts/sculpt.ts', '--test-db', '--once'],
      { timeout: 330000 },
    )
    const media = owner.waitForResponse((r) => r.url().startsWith(baseURL + '/sculpt/') && r.ok())
    await click(owner, 'Review reconstruction')
    await owner.waitForFunction(() => (document.querySelector('model-viewer') as any)?.loaded)
    const url = new URL((await media).url()).pathname
    assert.match(url!, /^\/sculpt\//)
    assert.equal((await guest.request.get(url!)).status(), 404)
    await owner.screenshot({ path: dir + '/review.jpg' })
    await click(owner, 'Approve AI preview')
    await owner.getByText(/Approved for/).waitFor()
    assert.equal((await guest.request.get(url!)).status(), 200)
    await guest.goto('/figure/' + id + '#3d')
    await guest.waitForFunction(() => (document.querySelector('model-viewer') as any)?.loaded)
    assert.equal(
      await guest.locator('model-viewer').evaluate((el) => Boolean((el as any).ar)),
      false,
    )
    await click(owner, 'Hide reconstruction')
    await owner.getByText(/Private draft ready/).waitFor()
    assert.equal((await guest.request.get(url!)).status(), 404)
    assert.deepEqual(errors, [])
    console.log(
      'PASS owner upload, real CPU inference, private review, publication, mobile loading, AR disabled and revocation',
    )
  } finally {
    await browser.close()
  }
}
run()
