// Part 2b: random trees. Survival in three engines, and every repair strategy in Chrome.
import { writeFileSync } from 'node:fs'
import { LIB, withEngine } from './src/engines.mjs'
import { randomTree } from './src/fuzz-gen.mjs'
import { STRATEGIES } from './src/strategies.mjs'

const COUNT = Number(process.argv[2] ?? 1500)
const items = Array.from({ length: COUNT }, (_, i) => ({ id: `fuzz-${i}`, spec: randomTree(1000 + i) }))
const rows = new Map(items.map((i) => [i.id, { id: i.id }]))
const versions = {}
for (const engine of ['chrome', 'firefox', 'webkit']) {
  await withEngine(engine, async (session) => {
    versions[engine] = session.version
    const page = await session.open('about:blank')
    await page.evaluate(LIB)
    for (const item of items) {
      try {
        const strategies = engine === 'chrome' ? STRATEGIES : []
        const r = JSON.parse(await page.evaluate(`E9.runCase(${JSON.stringify(item)}, ${JSON.stringify(strategies)}).then(JSON.stringify)`))
        const row = rows.get(item.id)
        row[`${engine}Same`] = r.same
        row[`${engine}NoScriptSame`] = r.sameNoScript
        if (engine === 'chrome') {
          row.spec = item.spec
          row.diffAt = r.diffAt
          row.repairs = Object.fromEntries(Object.entries(r.repairs).map(([k, v]) => [k, { status: v.status, steps: v.steps, losses: v.losses.length, kinds: v.losses.map((l) => l.code) }]))
        }
      } catch (error) {
        rows.get(item.id)[`${engine}Error`] = String(error.message).slice(0, 120)
      }
    }
  }, { timeLimitMs: 2_400_000 })
}
writeFileSync('out/fuzz.json', JSON.stringify({ versions, rows: [...rows.values()] }))
const all = [...rows.values()]
const n = (f) => all.filter(f).length
console.log('trees', all.length, 'survive chrome', n((r) => r.chromeSame), 'firefox', n((r) => r.firefoxSame), 'webkit', n((r) => r.webkitSame), 'errors', n((r) => r.chromeError || r.firefoxError || r.webkitError))
const failing = all.filter((r) => r.chromeSame === false)
const t = {}
for (const s of STRATEGIES) t[s] = { converged: 0, stuck: 0, cycle: 0, limit: 0 }
for (const r of failing) for (const [s, v] of Object.entries(r.repairs ?? {})) t[s][v.status]++
console.log('failing', failing.length); console.table(t)
