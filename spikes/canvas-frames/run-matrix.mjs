// usage: node run-matrix.mjs <chrome|firefox|webkit> [plain|record|force] [kind,...] [file-tag]
// Opens each page kind, reads every target in the task of the draw, on a timer and later,
// takes a screenshot as ground truth and writes out/<engine>-<mode>.json.
import { mkdirSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { kinds } from './pages.mjs'
import { startServers } from './server.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const pw = createRequire(join(here, '../../packages/harness/package.json'))('playwright-core')
const [engine = 'chrome', mode = 'plain', only, tag] = process.argv.slice(2)
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'

const HOOK = (force) => `(()=>{const rec=new WeakMap();const ogc=HTMLCanvasElement.prototype.getContext;
Object.defineProperty(window,'__hook',{value:Object.freeze({contexts:rec}),configurable:false});
HTMLCanvasElement.prototype.getContext=function(t,a){const w=${force}&&typeof t==='string'&&t.startsWith('webgl');
const g=ogc.call(this,t,w?{...(a||{}),preserveDrawingBuffer:true}:a);if(g)rec.set(this,{type:t,requested:a&&a.preserveDrawingBuffer});return g};
const oas=Element.prototype.attachShadow;window.__roots=[];
Element.prototype.attachShadow=function(i){const r=oas.call(this,i);window.__roots.push(r);return r}})()`

const RED = [200, 30, 30]
const near = (c, e) => c && e.every((v, i) => Math.abs(c[i] - v) <= 6)
const EXPECT_BLANK = ['legit-empty-2d', 'webgl-cleared-transparent', 'zero', 'noctx-probe']

// What a read amounts to, judged against what the page drew.
function judge(kind, r) {
  if (!r) return 'n/a'
  if (r.outcome === 'threw') return `threw ${r.err}`
  if (r.outcome === 'empty-string') return 'empty string'
  if (r.outcome === 'null') return 'null'
  if (r.outcome === 'copy-unreadable') return `copy tainted (${r.err})`
  if (r.outcome !== 'ok') return r.outcome
  if (r.nonTransparent === 0) return `blank${r.equalsKnownBlank ? ' (= known blank)' : ''}`
  if (kind.startsWith('video')) return `drawn ${r.width}x${r.height}`
  return near(r.center, RED) ? `drawn ${r.width}x${r.height}` : `wrong pixels ${r.center}`
}
const judgeAll = (kind, a) =>
  a && {
    toDataURL: judge(kind, a.toDataURL),
    toBlob: judge(kind, a.toBlob),
    drawImage: judge(kind, a.drawImage),
    ...(a.bitmap ? { bitmap: judge(kind, a.bitmap) } : {}),
    ...(a.state ? { state: a.state } : {}),
    drawImageCopyToDataURL: a.drawImageCopyToDataURL,
  }

async function launch() {
  const base = { headless: true }
  if (engine === 'chrome')
    return pw.chromium.launch({
      ...base,
      executablePath: CHROME,
      args: ['--autoplay-policy=no-user-gesture-required', '--proxy-server=socks5://127.0.0.1:9', '--proxy-bypass-list=127.0.0.1;localhost', '--disable-background-networking'],
    })
  return pw[engine].launch(base)
}

async function inFrames(page, kind, shotPage) {
  const out = {}
  for (const frame of page.frames()) {
    const labels = await frame.evaluate(() => (window.__targets ? window.__targets().map((t) => t.label) : null)).catch(() => null)
    if (!labels) continue
    for (const label of labels) {
      const key = frame === page.mainFrame() ? label : `frame:${label}`
      const same = await frame.evaluate((l) => (window.__same?.[l] ? CF.analyse(window.__same[l]) : null), label).catch((e) => ({ error: String(e) }))
      const timer = await frame.evaluate((l) => window.__timer?.[l] ?? null, label)
      const later = await frame.evaluate((l) => CF.read(window.__targets().find((t) => t.label === l).el), label)
      const extra = await frame.evaluate((l) => {
        const t = window.__targets().find((x) => x.label === l)
        const hook = window.__hook?.contexts.get(t.el)
        return { gl: t.gl ? CF.probeContext(t.el) : undefined, hook: hook ?? undefined, cssSize: [t.el.clientWidth, t.el.clientHeight] }
      }, label)
      let shot = null
      try {
        if (!extra.cssSize[0] || !extra.cssSize[1]) throw new Error('no box')
        const h = await frame.evaluateHandle((l) => window.__targets().find((t) => t.label === l).el, label)
        const png = await h.asElement().screenshot()
        const s = await shotPage.evaluate((b) => CF.pngStats(b), png.toString('base64'))
        shot = { size: `${s.width}x${s.height}`, drawn: near(s.center, RED) ? 'red' : `center ${s.center}` }
      } catch (e) {
        shot = { error: String(e.message).split('\n')[0].slice(0, 80) }
      }
      out[key] = { sameTask: judgeAll(kind, same), timer: judgeAll(kind, timer), later: judgeAll(kind, later), extra, screenshot: shot }
    }
  }
  return out
}

const servers = await startServers()
const browser = await launch()
const names = only ? only.split(',') : Object.keys(kinds(servers.urls)).filter((k) => k !== 'frame-canvas')
const results = { engine, mode, version: browser.version(), kinds: {} }
for (const dpr of [1, 2]) {
  const context = await browser.newContext({ deviceScaleFactor: dpr, viewport: { width: 400, height: 300 } })
  const blocked = []
  await context.route('**/*', (route) => {
    const u = new URL(route.request().url())
    if (['127.0.0.1', 'localhost'].includes(u.hostname) || ['blob:', 'data:'].includes(u.protocol)) return route.continue()
    blocked.push(u.href)
    return route.abort()
  })
  if (mode !== 'plain') await context.addInitScript(HOOK(mode === 'force'))
  for (const kind of dpr === 2 ? ['dpr'] : names) {
    const page = await context.newPage()
    const logs = []
    page.on('pageerror', (e) => logs.push(String(e.message).slice(0, 100)))
    const entry = { dpr }
    try {
      await page.goto(`${servers.urls.A}/p/${kind}`)
      await page.waitForFunction(() => window.__ready === true, null, { timeout: 15000 })
      await page.waitForTimeout(700)
      entry.targets = await inFrames(page, kind, page)
      entry.page = await page.evaluate(() => ({ dpr: window.__dpr, gl: window.__gl, probe: window.__probe, laterGl: window.__laterGl, naive: window.__naive, parentAccess: window.__parentAccess, winAccess: window.__winAccess, videoError: window.__videoError, moments: window.__moments, poster: window.__posterResult }))
    } catch (e) {
      entry.error = String(e.message).split('\n')[0]
    }
    entry.pageErrors = logs
    results.kinds[dpr === 2 ? 'dpr@2' : kind] = entry
    await page.close()
  }
  results[`blocked-dpr${dpr}`] = blocked
  await context.close()
}
await browser.close()
await servers.close()
mkdirSync(join(here, 'out'), { recursive: true })
writeFileSync(join(here, 'out', `${engine}-${mode}${tag ? `-${tag}` : ''}.json`), JSON.stringify(results, null, 1))
console.log(engine, mode, results.version, 'kinds', Object.keys(results.kinds).length)
