// Part 2c (second half): what a repair changes besides looks: links, forms, controls, ids, lost text.
import { readFileSync, writeFileSync } from 'node:fs'
import { CASES } from './src/corpus.mjs'
import { LIB, withEngine } from './src/engines.mjs'
import { STRATEGIES } from './src/strategies.mjs'

const failing = new Set(JSON.parse(readFileSync('out/catalogue.json', 'utf8')).results.filter((r) => r.chromeSame === false).map((r) => r.id))
const rows = []
await withEngine('chrome', async (chrome) => {
  const page = await chrome.open('about:blank')
  await page.evaluate(LIB)
  for (const item of CASES) {
    if (!failing.has(item.id)) continue
    for (const strategy of STRATEGIES) {
      try {
        rows.push({ id: item.id, name: item.name, strategy, ...JSON.parse(await page.evaluate(`E9.semantics(${JSON.stringify(item)}, ${JSON.stringify(strategy)}).then(JSON.stringify)`)) })
      } catch (error) {
        rows.push({ id: item.id, strategy, error: String(error.message).slice(0, 100) })
      }
    }
  }
})
writeFileSync('out/semantics.json', JSON.stringify(rows))
const t = {}
for (const r of rows) {
  if (r.status !== 'converged') continue
  const x = (t[r.strategy] ??= { converged: 0, textLost: 0, linkChanged: 0, formChanged: 0, ownerChanged: 0, dupIds: 0, textOrderChanged: 0, elementsAdded: 0 })
  x.converged++
  if (r.textLost) x.textLost++
  if (r.linkChanged) x.linkChanged++
  if (r.formChanged) x.formChanged++
  if (r.ownerChanged) x.ownerChanged++
  if (r.dupIds) x.dupIds++
  if (!r.textSame) x.textOrderChanged++
  if (r.elementsAfter > r.elementsBefore) x.elementsAdded++
}
console.table(t)
