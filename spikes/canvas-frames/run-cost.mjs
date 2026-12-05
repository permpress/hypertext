// usage: node run-cost.mjs <chrome|firefox|webkit>  Cost of reading a large canvas.
import { mkdirSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const pw = createRequire(join(here, '../../packages/harness/package.json'))('playwright-core')
const engine = process.argv[2] ?? 'chrome'
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const browser = await (engine === 'chrome' ? pw.chromium.launch({ headless: true, executablePath: CHROME }) : pw[engine].launch({ headless: true }))
const page = await browser.newPage()
await page.setContent('<body></body>')

const result = await page.evaluate(async () => {
  // Seeded noise so the PNG is not trivially small: a gradient plus many coloured rectangles.
  let seed = 12345
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32)
  const draw2d = (n) => {
    const c = document.createElement('canvas')
    c.width = c.height = n
    const g = c.getContext('2d')
    const grad = g.createLinearGradient(0, 0, n, n)
    grad.addColorStop(0, '#c81e1e')
    grad.addColorStop(1, '#1e3cc8')
    g.fillStyle = grad
    g.fillRect(0, 0, n, n)
    for (let i = 0; i < 20000; i++) {
      g.fillStyle = `rgb(${rnd() * 255 | 0},${rnd() * 255 | 0},${rnd() * 255 | 0})`
      g.fillRect(rnd() * n, rnd() * n, 4 + rnd() * 60, 4 + rnd() * 60)
    }
    return c
  }
  const time = (f) => {
    const t = performance.now()
    const v = f()
    return [performance.now() - t, v]
  }
  const rows = []
  for (const n of [1024, 2048, 4096]) {
    const c = draw2d(n)
    const row = { size: n }
    const reps = []
    for (let i = 0; i < 3; i++) {
      const [ms, url] = time(() => c.toDataURL('image/png'))
      reps.push({ ms: Math.round(ms), chars: url.length })
    }
    row.toDataURLpng = reps
    const [msJ, urlJ] = time(() => c.toDataURL('image/jpeg', 0.9))
    row.toDataURLjpeg = { ms: Math.round(msJ), chars: urlJ.length }
    const [msW, urlW] = time(() => c.toDataURL('image/webp', 0.9))
    row.toDataURLwebp = { ms: Math.round(msW), chars: urlW.length, supported: urlW.startsWith('data:image/webp') }
    // toBlob: how long the call holds the main thread, and when the blob arrives.
    const ticks = []
    let last = performance.now()
    const iv = setInterval(() => {
      const now = performance.now()
      ticks.push(now - last)
      last = now
    }, 1)
    const t0 = performance.now()
    const blob = await new Promise((res) => {
      c.toBlob(res, 'image/png')
      row.toBlobCallMs = Math.round(performance.now() - t0)
    })
    row.toBlobTotalMs = Math.round(performance.now() - t0)
    clearInterval(iv)
    row.toBlobBytes = blob.size
    row.toBlobMaxMainThreadGapMs = Math.round(Math.max(0, ...ticks))
    const [msD, copy] = time(() => {
      const k = document.createElement('canvas')
      k.width = k.height = n
      k.getContext('2d').drawImage(c, 0, 0)
      return k
    })
    row.drawImageMs = Math.round(msD)
    const [msG] = time(() => c.getContext('2d').getImageData(0, 0, n, n))
    row.getImageDataMs = Math.round(msG)
    row.base64DecodeMs = Math.round(time(() => Uint8Array.from(atob(reps[0] && c.toDataURL().split(',')[1]), (ch) => ch.charCodeAt(0)))[0])
    rows.push(row)
  }
  // A 4096 WebGL canvas that keeps its buffer.
  const gc = document.createElement('canvas')
  gc.width = gc.height = 4096
  const gl = gc.getContext('webgl', { preserveDrawingBuffer: true })
  gl.clearColor(0.8, 0.1, 0.1, 1)
  gl.clear(gl.COLOR_BUFFER_BIT)
  const [msGl, urlGl] = time(() => gc.toDataURL('image/png'))
  const maxHeap = performance.memory ? performance.memory.usedJSHeapSize : null
  return { rows, webgl4096: { ms: Math.round(msGl), chars: urlGl.length }, usedJSHeapSize: maxHeap }
})
mkdirSync(join(here, 'out'), { recursive: true })
writeFileSync(join(here, 'out', `cost-${engine}.json`), JSON.stringify({ engine, version: browser.version(), ...result }, null, 1))
console.log(JSON.stringify(result, null, 1))
await browser.close()
