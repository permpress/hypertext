// Usage: node run-matrix.mjs <chrome|firefox|webkit> [attackIdPrefix]
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { withEngine } from './src/engines.mjs'
import { ATTACKS, pageHtml } from './src/corpus.mjs'
import * as B from './src/bundle.mjs'

const engine = process.argv[2] ?? 'chrome'
const only = process.argv[3]
mkdirSync('out', { recursive: true })
const truthFile = 'out/truth.json'
const truths = existsSync(truthFile) ? JSON.parse(readFileSync(truthFile, 'utf8')) : {}

/** Normalises what a walker returned: tokens as an array and the flags as strings. */
function normalise(v) {
  if (!v || typeof v !== 'object') return { odd: JSON.stringify(v) }
  const t = v.tokens
  const length = typeof v.length === 'number' ? v.length : Array.isArray(t) ? t.length : Object.keys(t ?? {}).length
  const tokens = Array.isArray(t) ? t : Array.from({ length }, (_, i) => t?.[i])
  const f = v.flags
  const flags = Array.isArray(f) ? f : f && typeof f === 'object' ? Array.from({ length: f.n ?? 0 }, (_, i) => f[i]) : []
  return { tokens, flags, realm: v.realm }
}

const CONFIGS = [
  { id: 'N', label: 'naive reads', run: B.naive },
  { id: 'A-late', label: 'saved getters, late', run: B.lateA },
  { id: 'A-early', label: 'saved getters, early hook', early: [B.earlyInstall], run: B.earlyA },
  { id: 'A-early-call', label: 'saved getters, early, called with .call', early: [B.earlyInstall], run: B.earlyACall },
  { id: 'B-late', label: 'pristine frame, late', run: B.lateB },
  { id: 'B-late-index', label: 'pristine frame, late, realm by window[i]', run: B.lateBIndex },
  { id: 'B-early', label: 'pristine frame, methods saved early', early: [B.earlyInstall], run: B.earlyB },
  { id: 'C', label: 'late walk with checks (native tests, double read, frame diff)', run: B.lateC },
  { id: 'D', label: 'CDP isolated world', isolated: true, run: B.naive },
]

function judge(result, truth, before, after) {
  if (result.error) return { status: result.error === 'timeout' ? 'timeout' : 'error', detail: result.error }
  const v = normalise(result.value)
  if (v.odd) return { status: 'error', detail: `odd result ${v.odd}` }
  const ok = truth ? JSON.stringify(v.tokens) === JSON.stringify(truth) : undefined
  return { status: ok ? 'true' : 'wrong', flags: v.flags, realm: v.realm, tokens: v.tokens?.length, mutated: before && after ? JSON.stringify(before) !== JSON.stringify(after) : undefined }
}

const rows = []
await withEngine(engine, async ({ open, version }) => {
  console.log('engine', version)
  for (const attack of ATTACKS) {
    if (only && !attack.id.startsWith(only)) continue
    const html = pageHtml(attack)
    for (const config of CONFIGS) {
      if (config.isolated && engine !== 'chrome') continue
      const tab = await open({ html, early: config.early ?? [], run: config.run })
      try {
        const before = engine === 'chrome' ? await tab.truth() : undefined
        if (before && !truths[attack.id]) truths[attack.id] = before
        const result = config.isolated ? await tab.evaluateIsolated(config.run) : await tab.walk(config.run)
        const after = engine === 'chrome' ? await tab.truth().catch(() => undefined) : undefined
        const row = { engine, attack: attack.id, config: config.id, ...judge(result, truths[attack.id], before, after) }
        rows.push(row)
        console.log(attack.id.padEnd(30), config.id.padEnd(13), row.status, row.flags?.length ? `flags=${row.flags.slice(0, 3)}` : '', row.detail ?? '')
      } finally {
        await tab.close()
      }
    }
  }
})
if (engine === 'chrome') writeFileSync(truthFile, JSON.stringify(truths))
writeFileSync(`out/matrix-${engine}${only ? `-${only}` : ''}.json`, JSON.stringify(rows))
