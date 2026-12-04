// Part 2a: for every case that does not survive, run each repair strategy in Chrome until the
// re-parsed tree equals the repaired tree, or it gives up.
import { readFileSync, writeFileSync } from 'node:fs'
import { CASES } from './src/corpus.mjs'
import { LIB, withEngine } from './src/engines.mjs'
import { STRATEGIES } from './src/strategies.mjs'

const catalogue = JSON.parse(readFileSync('out/catalogue.json', 'utf8'))
const failing = new Set(catalogue.results.filter((r) => r.chromeSame === false).map((r) => r.id))
const out = []
await withEngine('chrome', async (chrome) => {
  const page = await chrome.open('about:blank')
  await page.evaluate(LIB)
  for (const item of CASES) {
    if (!failing.has(item.id)) continue
    try {
      const r = JSON.parse(await page.evaluate(`E9.runCase(${JSON.stringify(item)}, ${JSON.stringify(STRATEGIES)}).then(JSON.stringify)`))
      for (const v of Object.values(r.repairs)) if (v.status !== "converged") delete v.html
      out.push({ id: item.id, cls: item.cls, name: item.name, diffAt: r.diffAt, repairs: r.repairs })
    } catch (error) {
      out.push({ id: item.id, error: String(error.message).slice(0, 200) })
    }
  }
})
writeFileSync('out/repair.json', JSON.stringify(out, null, 1))
const tally = {}
for (const s of STRATEGIES) tally[s] = { converged: 0, stuck: 0, cycle: 0, limit: 0 }
for (const r of out) for (const [s, v] of Object.entries(r.repairs ?? {})) tally[s][v.status]++
console.log(out.length, 'failing cases'); console.table(tally)
