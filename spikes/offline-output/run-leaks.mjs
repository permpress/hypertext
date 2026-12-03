// Gate 2: which detectors notice each planted remote reference, per engine.
import { writeFileSync } from 'node:fs'
import { ENGINES, sleep, withContext, writePage } from './lib/browsers.mjs'
import { CASES, hostFor, urlFor } from './lib/cases.mjs'
import { scanHtml } from './lib/scan.mjs'
import { sinkhole } from './lib/sinkhole.mjs'

const only = process.env.E1_CASES?.split(',')
const engines = process.env.E1_ENGINES?.split(',') ?? ENGINES
const rows = []
// route interception can change what a browser does, so it gets its own pass
const route = process.argv.includes('--route')

async function one(engine, c, variant) {
  const host = hostFor(c.id, variant, engine)
  const html = c.make(urlFor(host), c.variants[variant])
  const url = writePage(`${c.id}.${variant}.${engine}`, html)
  const sink = await sinkhole()
  const seen = { request: [], requestfailed: [], console: [], violation: [], route: [] }
  const hit = (s) => String(s).includes(host)
  try {
    await withContext(engine, { proxy: { server: `socks5://127.0.0.1:${sink.port}` } }, async (ctx, page) => {
      ctx.on('request', (q) => hit(q.url()) && seen.request.push(q.resourceType()))
      ctx.on('requestfailed', (q) => hit(q.url()) && seen.requestfailed.push(q.failure()?.errorText))
      ctx.on('console', (m) => (hit(m.text()) || hit(m.location()?.url)) && seen.console.push(m.text().replace(/\s+/g, ' ').slice(0, 200)))
      await ctx.exposeBinding('e1violation', (_, v) => hit(v.blocked) && seen.violation.push(v.directive))
      await ctx.addInitScript(() => addEventListener('securitypolicyviolation', (e) => window.e1violation({ blocked: e.blockedURI, directive: e.effectiveDirective }), true))
      if (route) await ctx.route((u) => u.protocol.startsWith('http'), (r) => { if (hit(r.request().url())) seen.route.push(r.request().resourceType()); return r.continue() })
      await page.goto(url).catch((e) => { seen.gotoError = e.message.split('\n')[0] })
      await sleep(700)
      if (c.action === 'click') await page.click('#act', { timeout: 3000, noWaitAfter: true }).catch((e) => { seen.actionError = e.message.split('\n')[0] })
      if (c.action === 'hover') await page.hover('#act', { timeout: 3000 })
      if (c.action === 'print') await page.emulateMedia({ media: 'print' })
      await sleep(1100)
    })
  } catch (e) { seen.error = e.message.split('\n')[0] }
  const reached = sink.log.filter((e) => hit(e.host))
  const stray = sink.log.filter((e) => !String(e.host).includes('.sinkhole.test')).map((e) => e.host ?? '(no host)')
  sink.close()
  const staticHit = scanHtml(html).some((r) => hit(r.url) || r.url === 'x.png')
  const ports = [...new Set(reached.map((e) => `${e.host.split(':')[1]}${e.tls ? '/tls' : ''}`))]
  return { engine, id: c.id, variant, connections: reached.length, requests: reached.filter((e) => e.request).length, ports, stray, ...seen, static: staticHit }
}

for (const engine of engines) {
  const jobs = CASES.filter((c) => !only || only.includes(c.id)).flatMap((c) => Object.keys(c.variants).map((v) => [c, v]))
  let next = 0
  await Promise.all(Array.from({ length: 3 }, async () => {
    while (next < jobs.length) { const [c, v] = jobs[next++]; rows.push(await one(engine, c, v)) }
  }))
  console.error(engine, 'done', jobs.length)
}
rows.sort((a, b) => a.engine.localeCompare(b.engine) || a.id.localeCompare(b.id) || a.variant.localeCompare(b.variant))
writeFileSync(`out/leaks${route ? '-route' : ''}.json`, JSON.stringify(rows, null, 1))
const mark = (r) => [r.connections ? `SINK(${r.requests ? 'http' : r.ports.some((p) => p.endsWith('tls')) ? 'tls' : 'tcp'})` : '', r.request.length ? 'req' : '', r.requestfailed.length ? 'fail' : '', r.console.length ? 'con' : '', r.violation.length ? 'viol' : '', r.route.length ? 'route' : '', r.static ? 'static' : ''].filter(Boolean).join(' ')
for (const r of rows) console.log(r.engine.padEnd(16), r.id.padEnd(20), r.variant.padEnd(12), mark(r), r.stray.length ? `stray=${[...new Set(r.stray)]}` : '', r.error ?? '', r.gotoError ?? '', r.actionError ?? '')
