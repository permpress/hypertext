// Adopt the parser's tree and write it again until it reads back as itself: catalogue, random trees, hostile cases.
import { readFileSync, writeFileSync } from 'node:fs'
import { CASES } from './src/corpus.mjs'
import { HOSTILE } from './src/hostile.mjs'
import { LIB, withEngine } from './src/engines.mjs'
import { randomTree } from './src/fuzz-gen.mjs'

const failing = new Set(JSON.parse(readFileSync('out/catalogue.json', 'utf8')).results.filter((r) => r.chromeSame === false).map((r) => r.id))
const out = { catalogue: [], fuzz: [], hostile: [] }
await withEngine('chrome', async (chrome) => {
  const page = await chrome.open('about:blank')
  await page.evaluate(LIB)
  const run = async (item, withFilter) => JSON.parse(await page.evaluate(`E9.adopt(${JSON.stringify(item)}, ${withFilter}).then(JSON.stringify)`))
  for (const item of CASES) if (failing.has(item.id)) out.catalogue.push({ id: item.id, name: item.name, ...(await run(item, false)) , html: undefined })
  for (let i = 0; i < 1500; i++) {
    const item = { id: `fuzz-${i}`, spec: randomTree(1000 + i) }
    const r = await run(item, false)
    out.fuzz.push({ id: item.id, status: r.status, steps: r.steps })
  }
  for (const item of HOSTILE) for (const f of [true, false]) { const r = await run(item, f); out.hostile.push({ id: item.id, filter: f, status: r.status, steps: r.steps, scan: r.scan?.length ?? null }) }
})
writeFileSync('out/adopt.json', JSON.stringify(out))
const tally = (rows) => { const t = {}; for (const r of rows) { const k = `${r.status}${r.status === 'converged' ? ` in ${r.steps}` : ''}`; t[k] = (t[k] ?? 0) + 1 } return t }
console.log('catalogue', tally(out.catalogue)); console.log('fuzz', tally(out.fuzz.filter(() => true)))
console.log('hostile filtered', tally(out.hostile.filter((r) => r.filter)), 'active content left', out.hostile.filter((r) => r.filter && r.scan).length)
console.log('hostile unfiltered', tally(out.hostile.filter((r) => !r.filter)), 'with active content', out.hostile.filter((r) => !r.filter && r.scan).length)
