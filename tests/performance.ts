import { chromium } from 'playwright'
import fs from 'node:fs'
async function run() {
  const browser = await chromium.launch({ channel: 'chrome' })
  const results: object[] = []
  try {
    for (const route of ['/', '/shop', '/figure/itachi']) {
      for (const width of [390, 1440]) {
        const page = await browser.newPage({ viewport: { width, height: 900 } })
        await page.addInitScript(() => {
          const lab = { lcp: 0, cls: 0 }
          Object.assign(window, { lab })
          new PerformanceObserver((list) => {
            for (const entry of list.getEntries()) lab.lcp = entry.startTime
          }).observe({ type: 'largest-contentful-paint', buffered: true })
          new PerformanceObserver((list) => {
            for (const entry of list.getEntries())
              if ('value' in entry && 'hadRecentInput' in entry && !entry.hadRecentInput)
                lab.cls += Number(entry.value)
          }).observe({ type: 'layout-shift', buffered: true })
        })
        await page.goto('http://127.0.0.1:3411' + route)
        await page.waitForTimeout(1500)
        const stats = await page.evaluate(() => {
          const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming
          return {
            ...(window as unknown as { lab: object }).lab,
            ttfb: nav.responseStart,
            transferredBytes:
              nav.transferSize +
              (performance.getEntriesByType('resource') as PerformanceResourceTiming[]).reduce(
                (s, e) => s + e.transferSize,
                0,
              ),
          }
        })
        results.push({ route, width, ...stats })
        await page.close()
      }
    }
    fs.writeFileSync(
      (process.env.REVIEW_DIR || 'docs/evidence') + '/performance.json',
      JSON.stringify(results, null, 2),
    )
    console.table(results)
  } finally {
    await browser.close()
  }
}
run()
