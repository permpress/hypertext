// Gate 1: the correct file renders everything and makes no network connection.
import { mkdirSync, writeFileSync } from 'node:fs'
import { PNG } from 'pngjs'
import { ENGINES, sleep, within, withContext, writePage } from './lib/browsers.mjs'
import { good, probes } from './lib/good.mjs'
import { scanHtml } from './lib/scan.mjs'
import { sinkhole } from './lib/sinkhole.mjs'

mkdirSync('out/shots', { recursive: true })
const html = good()
const url = writePage('good', html)
const staticRefs = scanHtml(html)
const results = { staticRefs, engines: {} }

const inspect = () => {
  const el = (id) => document.getElementById(id)
  const width = (root, id) => root.getElementById(id)?.getBoundingClientRect().width
  const out = { fonts: [...document.fonts].map((f) => `${f.family.replace(/["']/g, '')}:${f.status}`), widths: {}, images: {} }
  for (const s of document.querySelectorAll('span[id]')) out.widths[s.id] = s.getBoundingClientRect().width
  for (const i of document.images) out.images[i.id] = i.naturalWidth
  const host = el('host')
  if (host) {
    out.openRoot = host.shadowRoot?.mode ?? null
    out.shadowTemplateLeft = !!host.querySelector('template')
    out.nestedRoot = [...host.shadowRoot.querySelectorAll('div')].some((d) => d.shadowRoot)
    for (const id of ['s-hoisted', 's-local']) out.widths[id] = width(host.shadowRoot, id)
    out.closedRootHidden = el('closedhost').shadowRoot === null && el('closedhost').childElementCount === 0
    out.audio = { readyState: el('audio').readyState, duration: el('audio').duration, error: el('audio').error?.code ?? null }
  }
  return out
}

for (const engine of ENGINES) {
  const sink = await sinkhole()
  results.engines[engine] = await withContext(engine, { proxy: { server: `socks5://127.0.0.1:${sink.port}` } }, async (ctx, page) => {
    const r = { version: ctx.browser()?.version(), requests: [], console: [], pixels: [], frames: {} }
    ctx.on('request', (q) => r.requests.push(q.url().slice(0, 30).replace(/file:.*/, 'file: (the page)')))
    page.on('console', (m) => r.console.push(m.text().slice(0, 300)))
    await page.goto(url)
    await sleep(2000)
    const shot = PNG.sync.read(await page.screenshot({ path: `out/shots/good-${engine}.png` }))
    for (const [name, x, y, want] of probes) {
      const i = (y * shot.width + x) * 4
      const got = shot.data.subarray(i, i + 3).toString('hex')
      r.pixels.push({ name, want, got, pass: got === want })
    }
    for (const [i, f] of page.frames().entries()) {
      try { r.frames[f.name() || (i ? `nested${i}` : 'top')] = await within(3000, f.evaluate(inspect)) } catch (e) { r.frames[`frame${i}`] = e.message }
    }
    // fire conditional CSS before counting connections
    await page.mouse.move(30, 70); await page.mouse.wheel(0, 2000); await sleep(300)
    await page.setViewportSize({ width: 320, height: 600 }); await page.emulateMedia({ media: 'print', colorScheme: 'dark' }); await sleep(1000)
    r.sinkhole = sink.log.map((e) => ({ ...e }))
    return r
  })
  // the same file with the browser's own offline switch on
  results.engines[engine].offlineMode = await withContext(engine, {}, async (ctx, page) => {
    await ctx.setOffline(true)
    await page.goto(url)
    await sleep(1500)
    const shot = PNG.sync.read(await page.screenshot())
    return { failedProbes: probes.filter(([, x, y, want]) => shot.data.subarray((y * shot.width + x) * 4, (y * shot.width + x) * 4 + 3).toString('hex') !== want).map((p) => p[0]) }
  })
  sink.close()
}
writeFileSync('out/render.json', JSON.stringify(results, null, 1))
console.log(`static scan of good.html: ${staticRefs.length} remote references`)
for (const [engine, r] of Object.entries(results.engines)) {
  const failed = r.pixels.filter((p) => !p.pass).map((p) => p.name)
  console.log(`${engine} ${r.version}: ${r.pixels.length - failed.length}/${r.pixels.length} pixel probes; failed: ${failed.join(', ') || 'none'}; ` +
    `sinkhole connections: ${r.sinkhole.length}; offline mode failed: ${r.offlineMode.failedProbes.join(', ') || 'none'}`)
  console.log(JSON.stringify(r.frames))
}
