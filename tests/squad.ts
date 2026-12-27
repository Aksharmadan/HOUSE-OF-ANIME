import assert from 'node:assert/strict'
import { mkdirSync, readFileSync } from 'node:fs'
import { chromium, type Page } from 'playwright'
import { AxeBuilder } from '@axe-core/playwright'
import sharp from 'sharp'
const dir = '.local/squad-checks'
mkdirSync(dir, { recursive: true })
const baseURL = 'http://127.0.0.1:3410'
const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true })
const ready = (p: Page) => p.locator('.squad-exports button:enabled').first().waitFor()
async function check(p: Page, name: string) {
  await p.waitForTimeout(550)
  assert(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    'overflow on ' + name,
  )
  await p.screenshot({ path: dir + '/' + name + '.jpg' })
  const a = await new AxeBuilder({ page: p }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()
  assert.deepEqual(
    a.violations.map((v) => [v.id, v.nodes.map((n) => n.target)]),
    [],
    name + ' accessibility',
  )
}
async function run() {
  const b = await chromium.launch({ channel: 'chrome' })
  const errors: string[] = []
  try {
    const c = await b.newContext({
      baseURL,
      viewport: { width: 1440, height: 960 },
      permissions: ['clipboard-read', 'clipboard-write'],
    })
    const p = await c.newPage()
    p.setDefaultTimeout(12000)
    p.on('pageerror', (e) => errors.push(e.message))
    await p.goto('/')
    await button(p, 'Manga mode').click()
    await p.mouse.move(1080, 440)
    await check(p, 'manga')
    await button(p, 'Pause scene').click()
    await button(p, 'Next figure').click()
    await p.getByText('Build a squad', { exact: true }).click()
    await ready(p)
    assert.match(await p.locator('.cast-slots button').first().innerText(), /Luffy/)
    await button(p, 'Reset').click()
    await ready(p)
    await check(p, 'desktop')
    for (const width of [1440, 1024, 768, 390]) {
      await p.setViewportSize({ width, height: 778 })
      for (const fraction of [0.5, 0.75, 1]) {
        await p.evaluate((fraction) => {
          window.scrollTo(0, fraction * (document.documentElement.scrollHeight - innerHeight))
        }, fraction)
        const preview = await p.locator('.squad-preview').boundingBox()
        const shop = await p.locator('.cast-shop').boundingBox()
        assert(preview && shop && preview.y + preview.height <= shop.y, 'Cast overlap at ' + width)
      }
    }
    await p.setViewportSize({ width: 1440, height: 960 })
    await p.evaluate(() => window.scrollTo(0, 0))
    await button(p, 'Play intro · 6s').click()
    await p.waitForTimeout(1750)
    await p.screenshot({ path: dir + '/playing.jpg' })
    await button(p, 'Stop').click()
    await button(p, 'Export video').click()
    await button(p, 'Cancel export').click()
    await button(p, 'Export video').click()
    const [film] = await Promise.all([
      p.waitForEvent('download'),
      p.getByText('Save video', { exact: true }).click(),
    ])
    await film.saveAs(dir + '/' + film.suggestedFilename())
    const bytes = readFileSync(await film.path())
    assert(bytes.length > 50000)
    console.log('PASS film preview, stop, cancel, export', film.suggestedFilename(), bytes.length)
    await button(p, 'Cast Naruto Uzumaki').click()
    await button(p, 'Cast Monkey D. Luffy').click()
    await p.getByLabel('Squad name').fill('Moon Hunters')
    await button(p, 'Neon').click()
    await ready(p)
    await check(p, 'neon')
    await button(p, 'Manga').click()
    await ready(p)
    const [art] = await Promise.all([p.waitForEvent('download'), button(p, 'Wallpaper').click()])
    const metadata = await sharp(await art.path()).metadata()
    assert.deepEqual([metadata.format, metadata.width, metadata.height], ['png', 1080, 1920])
    await button(p, 'Copy remix link').click()
    await button(p, 'Copied').waitFor()
    const url = await p.evaluate(() => navigator.clipboard.readText())
    assert.equal(new URL(url).origin, baseURL)
    assert.deepEqual(new URLSearchParams(new URL(url).hash.slice(1)).getAll('cast'), [
      'naruto',
      'luffy',
      'gojo',
    ])
    await button(p, 'Show on my homepage').click()
    await p.locator('.my-headliner').waitFor()
    assert.equal(await button(p, 'Manga mode').getAttribute('aria-pressed'), 'true')
    await p.reload()
    await p.getByText('Moon Hunters', { exact: true }).waitFor()
    await check(p, 'personal')
    await button(p, 'Restore original').click()
    await p.locator('.my-headliner').waitFor({ state: 'hidden' })
    await p.goto('/studio')
    await ready(p)
    assert.equal(await p.getByLabel('Squad name').inputValue(), 'Moon Hunters')
    console.log('PASS cast swaps, wallpaper, styles, copy, personalized home, reset, saved draft')
    const phone = await b.newContext({
      baseURL,
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
      reducedMotion: 'reduce',
    })
    const m = await phone.newPage()
    m.on('pageerror', (e) => errors.push(e.message))
    m.setDefaultTimeout(8000)
    await m.goto(url)
    await ready(m)
    assert.equal(await m.getByLabel('Squad name').inputValue(), 'Moon Hunters')
    await check(m, 'phone')
    await button(m, 'Show on my homepage').tap()
    await m.locator('.my-headliner').waitFor()
    await check(m, 'phone-home')
    assert.equal(
      await m.locator('.scene-wipe').evaluate((el) => getComputedStyle(el).animationName),
      'none',
    )
    await button(m, 'Next figure').tap()
    await m.locator('.cast-cta').tap()
    await ready(m)
    await button(m, 'Shuffle').tap()
    await ready(m)
    await button(m, 'Watch your intro').tap()
    await button(m, 'Stop').tap()
    const remix = await m.locator('canvas').getAttribute('aria-label')
    await m.reload()
    await ready(m)
    assert.equal(await m.locator('canvas').getAttribute('aria-label'), remix)
    await m.setViewportSize({ width: 768, height: 1024 })
    await check(m, 'tablet')
    await m.setViewportSize({ width: 320, height: 700 })
    await check(m, 'narrow')
    await m.locator('.cast-shop button').first().tap()
    await m.locator('.cast-shop button[aria-pressed=true]').waitFor()
    await m.locator('.cast-shop a').first().tap()
    await button(m, 'Add to bag').tap()
    await m.locator('.arrival-scene').waitFor()
    await button(m, 'Close').tap()
    await m.getByText('Make a squad intro').tap()
    await ready(m)
    await m.addInitScript(() => {
      Object.defineProperty(window, 'MediaRecorder', { value: undefined })
    })
    await m.reload()
    await ready(m)
    assert.equal(await button(m, 'Export video').count(), 0)
    assert(await button(m, 'Wallpaper').isEnabled())
    assert.deepEqual(errors, [])
    console.log(
      'PASS phone, narrow, tablet, touch, reduced motion, wishlist, bag, return to studio, axe',
    )
  } finally {
    await b.close()
  }
}
run()
