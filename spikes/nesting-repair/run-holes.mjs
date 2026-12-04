// Part 2c: can a repair open a hole? Hostile payloads at nesting HTML cannot express, every strategy,
// four orderings, then each final file loaded in three engines with no policy and events poked.
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { HOSTILE } from './src/hostile.mjs'
import { LIB, fileUrl, withEngine } from './src/engines.mjs'
import { STRATEGIES } from './src/strategies.mjs'

const OUT = resolve('out')
mkdirSync(`${OUT}/holes`, { recursive: true })
const ORDERS = ['filter-repair', 'repair-filter', 'nofilter', 'single-pass']
const runs = []
const versions = {}
await withEngine('chrome', async (chrome) => {
  versions.chrome = chrome.version
  const page = await chrome.open('about:blank')
  await page.evaluate(LIB)
  for (const item of HOSTILE)
    for (const order of ORDERS)
      for (const strategy of STRATEGIES) {
        const before = { requests: page.log.requests.length, dialogs: page.log.dialogs.length }
        try {
          const r = JSON.parse(await page.evaluate(`E9.holeRun(${JSON.stringify(item)}, ${JSON.stringify(strategy)}, ${JSON.stringify(order)}).then(JSON.stringify)`))
          r.loopRequests = page.log.requests.length - before.requests
          r.loopDialogs = page.log.dialogs.length - before.dialogs
          runs.push(r)
        } catch (error) {
          runs.push({ id: item.id, strategy, order, error: String(error.message).slice(0, 160) })
        }
      }
})
// Distinct final files: write each, no policy, load everywhere.
const unique = new Map()
for (const r of runs) if (r.html !== undefined) { const key = r.html; if (!unique.has(key)) unique.set(key, `${unique.size}`) ; r.file = unique.get(key) }
const wrapper = (s) => `<!doctype html><html><head><meta charset="utf-8"><title>t</title></head><body>${s}</body></html>`
for (const [html, n] of unique) writeFileSync(`${OUT}/holes/${n}.html`, wrapper(html))
const READ = `${LIB}; E9.poke(); JSON.stringify({ scan: E9.scan(E9.canon(document.body)), tree: E9.canon(document.body).length })`
const loads = {}
for (const engine of ['chrome', 'firefox', 'webkit'])
  await withEngine(engine, async (session) => {
    versions[engine] = session.version
    for (const [, n] of unique) {
      try {
        const page = await session.open(fileUrl(`${OUT}/holes/${n}.html`))
        const got = JSON.parse(await page.evaluate(READ))
        await new Promise((r) => setTimeout(r, 120))
        ;(loads[n] ??= {})[engine] = { scan: got.scan, requests: page.log.requests, scripts: page.log.scripts, dialogs: page.log.dialogs, console: page.log.console, sink: session.sinkhole.arrivals() }
        await page.close()
      } catch (error) {
        ;(loads[n] ??= {})[engine] = { error: String(error.message).slice(0, 120) }
      }
    }
  })
writeFileSync(`${OUT}/holes.json`, JSON.stringify({ versions, runs: runs.map((r) => ({ ...r, html: undefined })), loads }, null, 1))
const t = {}
for (const r of runs) {
  const k = `${r.order}`
  const row = (t[k] ??= { runs: 0, converged: 0, notConverged: 0, same: 0, reloadedHostile: 0, intendedHostile: 0, loopRequests: 0, loopDialogs: 0 })
  row.runs++
  if (r.status === 'converged') row.converged++; else row.notConverged++
  if (r.same) row.same++
  if (r.reloadedHostile?.length) row.reloadedHostile++
  if (r.intendedHostile?.length) row.intendedHostile++
  if (r.loopRequests) row.loopRequests++
  if (r.loopDialogs) row.loopDialogs++
}
console.table(t)
const fileTable = {}
for (const r of runs) {
  if (r.file === undefined) continue
  const key = r.order
  const row = (fileTable[key] ??= { files: 0, requests: 0, scripts: 0, dialogs: 0, hostileTree: 0 })
  row.files++
  for (const e of ['chrome', 'firefox', 'webkit']) {
    const l = loads[r.file]?.[e]
    if (!l) continue
    if (l.requests?.length) row.requests++
    if (l.scripts?.length) row.scripts++
    if (l.dialogs?.length) row.dialogs++
    if (l.scan?.length) row.hostileTree++
  }
}
console.table(fileTable)
