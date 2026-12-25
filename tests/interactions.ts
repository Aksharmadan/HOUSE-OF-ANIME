import { chromium } from 'playwright'
import assert from 'node:assert/strict'
async function run() {
  const browser = await chromium.launch({ channel: 'chrome' })
  const page = await browser.newPage({
    baseURL: 'http://127.0.0.1:3411',
    viewport: { width: 1280, height: 860 },
    reducedMotion: 'no-preference',
  })
  page.setDefaultTimeout(5500)
  try {
    await page.goto('/')
    const motion = await page
      .locator('.heroPhoto')
      .evaluate((el) => getComputedStyle(el).animationDuration)
    assert.equal(motion, '0.75s')
    await page.keyboard.press('Tab')
    assert.equal(await page.evaluate(() => document.activeElement?.textContent), 'Skip to content')
    await page.getByRole('button', { name: 'Search', exact: true }).click()
    await page.keyboard.press('Escape')
    await page.locator('dialog').waitFor({ state: 'hidden' })
    console.log('PASS keyboard skip link, search and Escape, standard motion configured')
    await page.emulateMedia({ reducedMotion: 'reduce' })
    assert.equal(
      await page.locator('.heroPhoto').evaluate((el) => getComputedStyle(el).animationName),
      'none',
    )
    await page.setViewportSize({ width: 320, height: 700 })
    await page.goto('/figure/itachi')
    await page.getByText('Buy now').click()
    await page.locator('.totals').waitFor()
    const code = page.getByLabel('Discount code')
    await code.fill('NOTACODE')
    await page.getByRole('button', { name: 'Apply' }).click()
    await page.getByText(/invalid, expired/).waitFor()
    await code.fill('')
    await page.getByRole('button', { name: 'Apply' }).click()
    await page.locator('.totals').waitFor()
    await page.getByText(/Place test order/).click()
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('name')), 'email')
    console.log('PASS reduced motion, mobile Buy now, invalid coupon recovery and required email')
    await page.goto('/bag')
    await page.getByRole('button', { name: 'Remove Itachi Uchiha' }).click()
    await page.getByText('Your bag is empty').waitFor()
    console.log('PASS removal from persistent bag')
    await page.goto('/shop')
    await page.getByLabel('Sort', { exact: true }).selectOption('low')
    const prices = (await page.locator('article .cardtext b').allTextContents()).map((s) =>
      Number(s.replace(/[^0-9.]/g, '')),
    )
    assert.ok(prices.length >= 8 && prices.every((n) => n > 0))
    assert.deepEqual(
      prices,
      [...prices].sort((a, b) => a - b),
    )
    await page.getByLabel('Sort', { exact: true }).selectOption('high')
    const desc = (await page.locator('article .cardtext b').allTextContents()).map((s) =>
      Number(s.replace(/[^0-9.]/g, '')),
    )
    assert.deepEqual(desc, [...prices].reverse())
    console.log('PASS ascending and descending price order')
  } finally {
    await browser.close()
  }
}
run()
