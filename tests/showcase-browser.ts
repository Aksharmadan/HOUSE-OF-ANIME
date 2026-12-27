import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { chromium, devices, type Page } from 'playwright'
import { AxeBuilder } from '@axe-core/playwright'
import { TOTP } from 'otpauth'
import sharp from 'sharp'
import { inbox } from './mailbox'

const base = 'http://127.0.0.1:3411'
const reports = process.env.REVIEW_DIR || '.local/showcase-review'
const click = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click()
const fill = (page: Page, key: string, value: string) =>
  page.locator('form [name="' + key + '"]').fill(value)
const changed = (page: Page, action: () => Promise<unknown>) =>
  Promise.all([page.waitForEvent('load'), action()])
function modelFixture() {
  // A small original QA prism is used only to verify the WebGL and upload pipeline.
  const vertices = new Float32Array([
    -0.08, 0, 0, 0.08, 0, 0, 0, 0.3, 0, -0.08, 0, 0, 0, 0, 0.08, 0, 0.3, 0,
  ])
  const geometry = Buffer.from(vertices.buffer)
  const json = JSON.stringify({
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, material: 0 }] }],
    materials: [
      {
        doubleSided: true,
        pbrMetallicRoughness: {
          baseColorFactor: [0.8, 0.25, 0.1, 1],
          metallicFactor: 0.05,
          roughnessFactor: 0.75,
        },
      },
    ],
    buffers: [{ byteLength: geometry.length }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: geometry.length, target: 34962 }],
    accessors: [
      {
        bufferView: 0,
        componentType: 5126,
        count: 6,
        type: 'VEC3',
        min: [-0.08, 0, 0],
        max: [0.08, 0.3, 0.08],
      },
    ],
  })
  const padded = Buffer.from(json.padEnd(Math.ceil(json.length / 4) * 4, ' '))
  const head = Buffer.alloc(20)
  head.write('glTF')
  head.writeUInt32LE(2, 4)
  head.writeUInt32LE(28 + padded.length + geometry.length, 8)
  head.writeUInt32LE(padded.length, 12)
  head.write('JSON', 16)
  const bin = Buffer.alloc(8)
  bin.writeUInt32LE(geometry.length)
  bin.writeUInt32LE(0x004e4942, 4)
  return Buffer.concat([head, padded, bin, geometry])
}
async function shot(page: Page, name: string, axe = false) {
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    true,
    name + ' horizontal overflow',
  )
  await page.screenshot({
    path: reports + '/' + name + '.jpg',
    fullPage: true,
    animations: 'disabled',
  })
  if (axe) {
    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
      .analyze()
    const findings = results.violations.map((v) => [v.id, v.nodes.map((n) => n.target)])
    assert.deepEqual(findings, [], name)
    console.log(
      'Axe passed',
      name,
      'manual checks',
      results.incomplete.map((i) => i.id).join(',') || 'none',
    )
  }
}
async function main() {
  mkdirSync(reports, { recursive: true })
  const browser = await chromium.launch({
    channel: 'chrome',
    args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
  })
  try {
    const context = await browser.newContext({
      baseURL: base,
      viewport: { width: 1440, height: 960 },
      reducedMotion: 'reduce',
    })
    const mobileContext = await browser.newContext({
      ...devices['Pixel 7'],
      baseURL: base,
      reducedMotion: 'reduce',
    })
    const owner = await context.newPage(),
      mobile = await mobileContext.newPage()
    owner.setDefaultTimeout(10000)
    mobile.setDefaultTimeout(10000)
    await owner.goto('/admin')
    await fill(owner, 'email', process.env.OWNER_EMAIL!)
    await fill(owner, 'password', process.env.OWNER_PASSWORD!)
    await fill(owner, 'code', new TOTP({ secret: process.env.OWNER_TOTP_SECRET! }).generate())
    await changed(owner, () => click(owner, 'Sign in'))
    await owner.getByRole('heading', { name: 'Overview', exact: true }).waitFor()
    await click(owner, 'Inventory')
    await owner.getByRole('button', { name: /Itachi Uchiha/ }).click()
    await click(owner, 'Open media studio')
    await owner.getByRole('heading', { name: /Itachi Uchiha · Media Studio/ }).waitFor()
    await owner
      .getByLabel('Upload studio film', { exact: true })
      .setInputFiles('public/films/itachi.mp4')
    await owner.getByText('File attached', { exact: true }).waitFor()
    await owner.getByLabel(/Feature this film/).check()
    const photos = await Promise.all(
      Array.from({ length: 8 }, (_, i) =>
        sharp({
          create: {
            width: 400,
            height: 400,
            channels: 3,
            background: { r: 36 + i * 17, g: 45, b: 62 + i * 7 },
          },
        })
          .png()
          .toBuffer(),
      ),
    )
    await owner.getByLabel('Add rotation frames', { exact: true }).setInputFiles(
      photos.map((buffer, i) => ({
        name: 'frame-0' + i + '.png',
        mimeType: 'image/png',
        buffer,
      })),
    )
    await owner.locator('.media-order li').nth(7).waitFor()
    await owner.getByLabel('Upload glb model', { exact: true }).setInputFiles({
      name: 'qa-prism.glb',
      mimeType: 'model/gltf-binary',
      buffer: modelFixture(),
    })
    await owner.getByText('File attached', { exact: true }).last().waitFor()
    await click(owner, 'Add hotspot')
    await owner.getByLabel('Hotspot title', { exact: true }).fill('QA geometry detail')
    await owner
      .getByLabel('Detail', { exact: true })
      .fill('Synthetic geometry used to exercise the viewer.')
    await owner.getByLabel('height (cm)', { exact: true }).fill('30')
    await owner.getByLabel('Verified exported dimensions and orientation').check()
    await owner.getByLabel('Enable View in Your Room on compatible devices').check()
    await click(owner, 'Save draft')
    await owner.getByText('Showcase draft saved', { exact: true }).waitFor()
    await mobile.goto('/figure/itachi')
    assert.equal(await mobile.getByRole('button', { name: '3D model', exact: true }).count(), 0)
    await click(owner, 'Preview draft')
    await owner.getByRole('heading', { name: 'Draft preview · Itachi Uchiha' }).waitFor()
    await shot(owner, 'owner-media')
    await click(owner, 'Publish showcase')
    await owner.getByText('Showcase published', { exact: true }).waitFor()
    await owner.getByRole('button', { name: 'Close', exact: true }).click()
    await click(owner, 'Drops')
    await click(owner, 'New drop')
    const drop = 'studio-release-' + randomUUID().slice(0, 8)
    await fill(owner, 'id', drop)
    await owner.getByLabel('Release title').fill('The exhibition release')
    await owner
      .getByLabel('Release story')
      .fill('An upcoming release configured in the local simulator.')
    await fill(owner, 'starts', new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 16))
    await click(owner, 'Add figure')
    await owner.locator('.release-allocation select').selectOption('itachi')
    await owner.getByLabel('Allocated units').fill('2')
    await owner.getByLabel('Release state').selectOption('published')
    await click(owner, 'Preview campaign')
    await owner.getByText('Campaign preview', { exact: true }).waitFor()
    await changed(owner, () => click(owner, 'Save release'))
    await mobile.goto('/drops/' + drop)
    await mobile.getByRole('heading', { name: 'The exhibition release' }).waitFor()
    await mobile.getByText('Upcoming', { exact: true }).waitFor()
    await shot(mobile, 'drop-mobile', true)
    const desktopContext = await browser.newContext({
      baseURL: base,
      viewport: { width: 1440, height: 960 },
      reducedMotion: 'reduce',
    })
    const desktop = await desktopContext.newPage()
    await desktop.goto('/figure/itachi')
    assert.equal(
      await desktop.getByRole('button', { name: 'Buy now', exact: true }).isEnabled(),
      false,
    )
    assert.equal(await desktop.locator('model-viewer').count(), 0)
    await shot(desktop, 'figure-desktop', true)
    await click(desktop, '3D model')
    await desktop.waitForFunction(() =>
      Boolean(
        (document.querySelector('model-viewer') as (HTMLElement & { loaded?: boolean }) | null)
          ?.loaded,
      ),
    )
    assert.equal(
      await desktop.getByRole('button', { name: 'View in your room', exact: true }).isVisible(),
      false,
    )
    await desktop.locator('.model-panel select').first().selectOption('light')
    await click(desktop, 'Reset camera')
    await desktop
      .locator('.model-panel .view-actions')
      .getByRole('button', { name: 'QA geometry detail' })
      .click()
    await desktop
      .getByText('Synthetic geometry used to exercise the viewer.', { exact: true })
      .waitFor()
    await shot(desktop, 'model-desktop')
    {
      await click(desktop, 'Studio film')
      const player = desktop.locator('.exhibit-stage video')
      await player.waitFor()
      await player.evaluate((node) => (node as HTMLVideoElement).play())
      await desktop.waitForFunction(() => (document.querySelector('video')?.currentTime ?? 0) > 0)
      const media = await player.getAttribute('src')
      assert.ok(media)
      const partial = await desktop.request.get(media, { headers: { Range: 'bytes=0-23' } })
      assert.equal(partial.status(), 206)
      assert.equal(partial.headers()['content-type'], 'video/mp4')
      console.log('Owner-uploaded silent MP4 played and returned verified partial content')
    }
    await mobile.goto('/')
    assert.equal(await mobile.locator('.cinema video').count(), 0)
    await click(mobile, 'Play scene')
    await mobile.waitForFunction(() =>
      Number(document.querySelector('.cinema video')?.getAttribute('data-playing') === 'true'),
    )
    assert.match(
      (await mobile.locator('.cinema video').getAttribute('src')) || '',
      /^\/exhibit-media\//,
    )
    await mobile.goto('/figure/itachi')
    await click(mobile, '360°')
    await mobile.getByText('1 / 8', { exact: true }).waitFor()
    const box = await mobile.locator('.turntable').boundingBox()
    assert.ok(box)
    const cdp = await mobileContext.newCDPSession(mobile)
    const y = box.y + box.height / 2,
      x = box.x + box.width / 2
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x: x - 42, y }],
    })
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await mobile.getByText('4 / 8', { exact: true }).waitFor()
    await click(mobile, 'Next angle')
    await mobile.getByText('5 / 8', { exact: true }).waitFor()
    await click(mobile, 'Reset')
    await mobile.getByText('1 / 8', { exact: true }).waitFor()
    await shot(mobile, 'turntable-mobile', true)
    await mobile.getByLabel('Compare with').selectOption('ruler')
    await mobile.getByText('Metric ruler · 30 cm', { exact: true }).waitFor()
    const email = randomUUID() + '@example.test'
    await mobile.goto('/account')
    await click(mobile, 'Create a collector account')
    for (const [key, value] of Object.entries({
      name: 'QA Collector',
      email,
      password: randomUUID(),
    }))
      await fill(mobile, key, value)
    await click(mobile, 'Send verification code')
    await mobile.getByText(/Check the test inbox/).waitFor()
    await fill(mobile, 'code', inbox(email))
    await changed(mobile, () => click(mobile, 'Create account'))
    await mobile.goto('/drops/' + drop)
    await click(mobile, 'Join waitlist')
    await mobile.getByText('You’re on the waitlist', { exact: true }).waitFor()
    await mobile.goto('/figure/gojo')
    await click(mobile, 'Buy now')
    await mobile.waitForURL('**/checkout')
    for (const [k, v] of Object.entries({
      name: 'QA Collector',
      email,
      street: '15 Test Lane',
      city: 'Meerut',
      state: 'Uttar Pradesh',
      pin: '250001',
      phone: '9000000000',
    }))
      await fill(mobile, k, v)
    await mobile.getByRole('button', { name: /Place test order/ }).click()
    await mobile.getByText('Order Confirmed', { exact: true }).waitFor()
    const ref = mobile.url().split('/').pop()!.slice(0, 8).toUpperCase()
    await owner.reload()
    for (const step of ['Mark packed', 'Create test shipment', 'Confirm delivery']) {
      await click(owner, 'Orders')
      await owner.locator('.orderRow').filter({ hasText: ref }).first().click()
      await click(owner, step)
      await changed(owner, () => click(owner, 'Confirm'))
    }
    await mobile.goto('/account')
    await mobile.getByRole('button', { name: 'Inspect Satoru Gojo', exact: true }).waitFor()
    await click(mobile, 'Room')
    await mobile.locator('.collection-toolbar select').last().selectOption('japanese')
    await mobile.locator('.collection-layout[data-room="japanese"]').waitFor()
    await shot(mobile, 'collection-mobile', true)
    await click(mobile, 'Inspect Satoru Gojo')
    await mobile.getByLabel('Private collection note').fill('A private synthetic note')
    await mobile.getByLabel('Favourite collectible').check()
    await click(mobile, 'Save collectible')
    await mobile.getByRole('dialog').waitFor({ state: 'hidden' })
    await click(mobile, 'Share')
    await click(mobile, 'Enable public link')
    const url = await mobile
      .getByRole('link', { name: 'Open public exhibition' })
      .getAttribute('href')
    assert.ok(url)
    await desktop.goto(url)
    await desktop.getByRole('heading', { name: 'Satoru Gojo' }).waitFor()
    assert.equal(await desktop.getByText('A private synthetic note', { exact: true }).count(), 0)
    await shot(desktop, 'public-collection', true)
    await click(mobile, 'Disable sharing')
    await mobile.getByRole('button', { name: 'Enable public link' }).waitFor()
    assert.equal((await desktop.goto(url))?.status(), 404)
    console.log(
      'Passed owner media upload and publishing, WebGL inspection, desktop AR fallback, mobile touch rotation, release scheduling, waitlist, simulated checkout, collector room and share revocation.',
    )
  } finally {
    await browser.close()
  }
}
main().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
