import type { Product } from '../lib/types'

import type { Look } from './squad-data'
export const duration = 6000
const white = '#fff8ea'
const dark = '#08080b'
const clamp = (x: number) => Math.min(1, Math.max(0, x))
const ease = (x: number) => 1 - (1 - clamp(x)) ** 4
const w = 1080,
  h = 1920
const height = 515,
  slant = 128

function tile(width: number, height: number) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const pen = canvas.getContext('2d')
  if (!pen) throw Error('Cannot open canvas')
  return pen
}
async function loadImage(src: string) {
  const image = new Image()
  image.src = src
  await image.decode()
  return image
}

// Each frame uses three pre-graded stills. Only the masks, lettering and light move.
async function portrait(p: Product, look: Look) {
  const photo = await loadImage(p.banner || p.image).catch(() => loadImage(p.image))
  const ctx = tile(w, height + slant)
  const wide = photo.naturalWidth / photo.naturalHeight > 1.45
  const scale =
    Math.max(w / photo.naturalWidth, ctx.canvas.height / photo.naturalHeight) * (wide ? 1.46 : 1)
  const width = photo.naturalWidth * scale,
    ph = photo.naturalHeight * scale
  const top = wide ? (ph - ctx.canvas.height) * 0.23 : 0
  ctx.drawImage(photo, -(width - w) * (wide ? 0.94 : 0.5), -top, width, ph)
  if (look !== 'Cinema') {
    const image = ctx.getImageData(0, 0, w, ctx.canvas.height)
    const pixels = image.data
    for (let i = 0; i < pixels.length; i += 4) {
      const l = clamp((0.28 * pixels[i] + 0.6 * pixels[i + 1] + 0.12 * pixels[i + 2]) / 185)
      if (look === 'Manga') {
        const dot = ((((i / 4) % w) % 7) - 3) ** 2 + ((Math.floor(i / 4 / w) % 7) - 3) ** 2
        const tone = clamp((l - 0.2) * 1.6) * (dot < 6 ? 0.6 : 1)
        pixels[i] = tone * 255
        pixels[i + 1] = tone * 250
        pixels[i + 2] = tone * 234
      } else {
        pixels[i] = l * 255 + Math.sin(l * Math.PI) * 48
        pixels[i + 1] = l * l * 245
        pixels[i + 2] = l * 255 + Math.sin(l * Math.PI) * 130 + 20
      }
    }
    ctx.putImageData(image, 0, 0)
  }
  const fade = ctx.createLinearGradient(0, height, w, height - slant)
  fade.addColorStop(0, '#050509c9')
  fade.addColorStop(0.47, '#05050900')
  ctx.fillStyle = fade
  ctx.fillRect(0, 0, w, height + slant)
  return ctx.canvas
}

export async function compose(cast: Product[], look: Look) {
  const [frames, logo] = await Promise.all([
    Promise.all(cast.map((p) => portrait(p, look))),
    loadImage('/mark.svg'),
    document.fonts.ready,
  ])
  const css = getComputedStyle(document.documentElement)
  const display = css.getPropertyValue('--title')
  const condensed = css.getPropertyValue('--word')
  const accent = look === 'Cinema' ? '#ff6935' : look === 'Neon' ? '#59ffeb' : '#ff4737'
  return (canvas: HTMLCanvasElement, title: string, ms: number) => {
    const ctx = canvas.getContext('2d')!
    function text(
      label: string,
      x: number,
      y: number,
      size: number,
      color = white,
      limit = w - 110,
      font = display,
    ) {
      ctx.fillStyle = color
      ctx.font = size + 'px ' + font + ',sans-serif'
      ctx.fillText(label.toUpperCase(), x, y, limit)
    }
    function panel(y: number, thickness: number, color: string) {
      ctx.fillStyle = color
      ctx.beginPath()
      ctx.moveTo(0, y)
      ctx.lineTo(w, y - slant)
      ctx.lineTo(w, y - slant + thickness)
      ctx.lineTo(0, y + thickness)
      ctx.closePath()
      ctx.fill()
    }
    ctx.fillStyle = dark
    ctx.fillRect(0, 0, w, h)
    frames.forEach((frame, i) => {
      const y = 70 + i * height
      const time = ms - i * 1120
      const reveal = ease(time / 1030)
      const name = ease((time - 250) / 620)
      ctx.save()
      panel(y + slant, height - 12, '#151518')
      ctx.clip()
      if (reveal < 1) {
        // A numbered leader fills the as-yet unopened panels.
        ctx.save()
        ctx.translate(52, y + height + slant - 55)
        ctx.rotate(-Math.atan(slant / w))
        text('0' + (i + 1), 0, 0, 410, '#262629')
        for (let x = 500; x < w; x += 19) {
          ctx.fillStyle = x % 2 ? '#373739' : '#252529'
          ctx.fillRect(x, -205, 6, 45)
        }
        ctx.restore()
      }
      // A diagonal blade exposes each panel in sequence.
      const edge = reveal * (w + 280)
      ctx.beginPath()
      ctx.moveTo(0, 0)
      ctx.lineTo(edge, 0)
      ctx.lineTo(edge - (height + slant) * 0.38, y + height + slant)
      ctx.lineTo(0, y + height + slant)
      ctx.clip()
      ctx.drawImage(frame, 0, y)
      const sweep = ctx.createLinearGradient(edge - 400, 0, edge, 0)
      sweep.addColorStop(0, '#ffffff00')
      sweep.addColorStop(0.6, accent)
      sweep.addColorStop(1, white)
      ctx.globalAlpha = (1 - reveal) * 0.85
      ctx.fillStyle = sweep
      ctx.fillRect(0, y, w, height + slant)
      ctx.globalAlpha = name
      ctx.translate(54 - (1 - name) * 120, y + height + slant - 82)
      ctx.rotate(-Math.atan(slant / w))
      ctx.shadowColor = '#000'
      ctx.shadowBlur = 20
      text(cast[i].series, 0, -77, 32, white, 580, condensed)
      text(cast[i].name, 0, 0, 76, white, 790)
      ctx.shadowBlur = 0
      ctx.fillStyle = accent
      ctx.fillRect(-24, -106, 8, 111)
      ctx.restore()
      ctx.save()
      ctx.translate(w - 118, y + 21)
      ctx.rotate(-Math.atan(slant / w))
      ctx.fillStyle = reveal ? accent : '#444'
      ctx.fillRect(0, 0, 88, 68)
      text('0' + (i + 1), 22, 52, 44, dark)
      ctx.restore()
    })
    // Moving print registration marks and a title lockup in the lower margin.
    const arrive = ease((ms - 3130) / 930)
    ctx.save()
    ctx.translate(0, 85 * (1 - arrive))
    ctx.globalAlpha = arrive
    panel(1868, 6, accent)
    ctx.translate(50, 1842)
    ctx.rotate(-Math.atan(slant / w))
    ctx.transform(1, 0, -0.12, 1, 0, 0)
    ctx.shadowBlur = 15
    ctx.shadowColor = '#000'
    text(title.trim() || 'Night shift', 0, 0, 138, white, 978)
    ctx.restore()
    ctx.save()
    ctx.translate(0, 141)
    ctx.rotate(-Math.atan(slant / w))
    ctx.fillStyle = accent
    ctx.fillRect(-20, 0, 1190, 6)
    ctx.restore()
    ctx.drawImage(logo, 44, 28, 57, 53)
    text('House of Anime', 120, 71, 44, white, 520, condensed)
    text('S Q U A D   /   0 3', 770, 1864, 35, accent, 258, condensed)
    ctx.fillStyle = accent
    for (let i = 0; i < 33; i++) {
      ctx.fillRect(55 + i * 8, 1880, i % 3 ? 2 : 5, 15)
    }
    if (ms > 3650 && ms < 5200) {
      ctx.save()
      ctx.globalCompositeOperation = 'screen'
      const x = ((ms - 3650) / 1550) * 2300 - 640
      const beam = ctx.createLinearGradient(x, 0, x + 370, 140)
      beam.addColorStop(0, 'transparent')
      beam.addColorStop(0.68, accent + '48')
      beam.addColorStop(0.72, '#fff3')
      beam.addColorStop(1, 'transparent')
      ctx.fillStyle = beam
      ctx.fillRect(0, 0, w, h)
      ctx.restore()
    }
    // Fine speed lines trail the cut, then settle into the final printable poster.
    for (let i = 0; i < 58; i++) {
      const t = (ms / 1300 + i * 0.365) % 1
      ctx.globalAlpha = Math.sin(t * Math.PI) * 0.75 * clamp((duration - ms) / 1100)
      ctx.fillStyle = i % 3 ? white : accent
      ctx.save()
      ctx.translate(t * 1450 - 230, ((i * 733) % h) - t * 170)
      ctx.rotate(-0.118)
      ctx.fillRect(0, 0, i % 3 ? 32 : 156, (i % 4) + 1)
      ctx.restore()
    }
    ctx.globalAlpha = 1
  }
}
