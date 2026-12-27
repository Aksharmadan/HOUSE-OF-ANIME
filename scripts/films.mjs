// Offline motion graphics. Source portraits and catalogue photography stay on this machine.
import { chromium } from 'playwright'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { readFileSync } from 'node:fs'
const browser = await chromium.launch({ channel: 'chrome' })
try {
  const page = await browser.newPage()
  for (const id of ['itachi', 'luffy']) {
    const images = ['-wide', ''].map(
      (s) =>
        'data:image/webp;base64,' +
        readFileSync('public/art/' + id + s + '.webp').toString('base64'),
    )
    await page.evaluate(
      async ({ images, id }) => {
        const [wide, figure] = await Promise.all(
          images.map(async (src) => {
            const img = new Image()
            img.src = src
            await img.decode()
            return img
          }),
        )
        const canvas = document.createElement('canvas'),
          w = (canvas.width = 1600),
          h = (canvas.height = 672),
          c = canvas.getContext('2d')
        const hot = id === 'itachi',
          tint = hot ? '255,82,24' : '100,192,255',
          white = hot ? '255,197,107' : '245,246,255'
        let seed = 71653
        const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647
        const particles = Array.from({ length: 154 }, (_, i) => [
          rand(),
          rand(),
          rand(),
          rand() * 6.283,
          1 + (i % 2),
        ])
        const tau = Math.PI * 2
        function glow(x, y, r, strength, col = tint) {
          const g = c.createRadialGradient(x, y, 0, x, y, r)
          g.addColorStop(0, 'rgba(' + col + ',' + strength + ')')
          g.addColorStop(1, 'rgba(' + col + ',0)')
          c.fillStyle = g
          c.fillRect(x - r, y - r, r * 2, r * 2)
        }
        const mat = document.createElement('canvas')
        mat.width = mat.height = 700
        const m = mat.getContext('2d')
        m.drawImage(figure, 0, 0, 700, 700)
        m.globalCompositeOperation = 'destination-in'
        const fade = m.createLinearGradient(0, 0, 700, 0)
        for (const [pos, a] of [
          [0, 0],
          [0.11, 1],
          [0.89, 1],
          [1, 0],
        ])
          fade.addColorStop(pos, 'rgba(0,0,0,' + a + ')')
        m.fillStyle = fade
        m.fillRect(0, 0, 700, 700)
        window.render = (i) => {
          const t = i / 240,
            a = t * tau
          c.globalCompositeOperation = 'source-over'
          c.fillStyle = '#0c090b'
          c.fillRect(0, 0, w, h)
          const scale = 1 + 0.115 * (1 - Math.cos(a))
          c.drawImage(wide, w * 0.74 * (1 - scale), h * 0.38 * (1 - scale), w * scale, h * scale)
          const change = Math.min(1, Math.max(0, Math.min((t - 0.43) * 20, (0.92 - t) * 20)))
          if (change > 0) {
            c.save()
            c.globalAlpha = change
            c.fillStyle = hot ? '#120606' : '#090d1c'
            c.fillRect(0, 0, w, h)
            glow(1140, 295, 600, 0.5)
            const size = h * (1.32 - 0.66 * (t - 0.43))
            c.drawImage(mat, w * 0.725 - size * 0.5, (h - size) * 0.33, size, size)
            c.restore()
          }
          c.globalCompositeOperation = 'screen'
          glow(w * (0.52 + 0.26 * Math.sin(a)), h * 0.85, 440, 0.2)
          for (const [x, y, z, phi, v] of particles) {
            const phase = (y + t * v) % 1
            const px = w * ((x + t + 0.038 * Math.sin(a + phi)) % 1),
              py = h * (1 - phase)
            const size = 0.6 + z * z * z * 3.6
            c.save()
            c.globalAlpha = Math.sin(phase * Math.PI) ** 2 * (0.52 + 0.41 * Math.sin(phi + a * 3))
            if (z > 0.6) glow(px, py, size * 6, 0.68)
            c.translate(px, py)
            c.rotate(-0.6 + Math.sin(a * 3 + phi) * 0.35)
            c.fillStyle = 'rgb(' + white + ')'
            c.beginPath()
            c.ellipse(0, 0, size * 1.44, 0.33 * size, 0, 0, tau)
            c.fill()
            c.restore()
          }
          for (let j = 0; j < 8; j++) {
            const phase = (j / 8 + t) % 1
            const x = w * (0.36 + 0.68 * ((j * 0.618) % 1)) + 100 * Math.sin(phase * 6 + j)
            const y = phase * (h + 140) - 70
            c.save()
            c.globalCompositeOperation = hot ? 'source-over' : 'screen'
            c.translate(x, y)
            c.rotate(j + phase * 5)
            c.scale(0.9 + 0.7 * Math.cos(j), Math.sin(j + phase * 9))
            c.globalAlpha = 0.8 * Math.sin(Math.PI * phase)
            c.fillStyle = hot ? '#0c0305' : '#acf0ff'
            c.beginPath()
            c.moveTo(-42, 0)
            c.quadraticCurveTo(-17, -21, 5, -10)
            c.lineTo(0, -4)
            c.lineTo(11, -8)
            c.quadraticCurveTo(28, -3, 43, 10)
            c.quadraticCurveTo(1, 7, -42, 0)
            c.fill()
            c.strokeStyle = hot ? '#a13922' : '#ffffff'
            c.beginPath()
            c.moveTo(-45, 0)
            c.quadraticCurveTo(-8, -6, 43, 10)
            c.stroke()
            c.restore()
          }
          for (const start of [0.455, 0.895]) {
            const k = (t - start) * 16
            if (Math.abs(k) > 1) continue
            c.save()
            c.translate(1160 + 700 * k, 330)
            c.rotate(0.46)
            c.scale(0.13, 1.65)
            glow(0, 0, 520, 0.7)
            glow(0, 0, 118, 0.8, white)
            c.restore()
          }
          return canvas.toDataURL('image/jpeg', 0.95).split(',')[1]
        }
      },
      { id, images },
    )
    const proc = spawn(
      process.env.FFMPEG || 'ffmpeg',
      [
        '-loglevel',
        'error',
        '-y',
        '-f',
        'image2pipe',
        '-vcodec',
        'mjpeg',
        '-r',
        '24',
        '-i',
        '-',
        '-threads',
        '3',
        '-an',
        '-c:v',
        'libx264',
        '-crf',
        '21',
        '-pix_fmt',
        'yuv420p',
        '-movflags',
        '+faststart',
        'public/films/' + id + '.mp4',
      ],
      { stdio: ['pipe', 'inherit', 'inherit'] },
    )
    const ended = once(proc, 'exit')
    for (let i = 0; i < 240; i++) {
      const frame = Buffer.from(await page.evaluate((i) => window.render(i), i), 'base64')
      if (!proc.stdin.write(frame)) await once(proc.stdin, 'drain')
    }
    proc.stdin.end()
    if ((await ended)[0]) throw Error('Encoding failed')
    console.log('Rendered', id)
  }
} finally {
  await browser.close()
}
