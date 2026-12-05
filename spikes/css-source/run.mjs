// Usage: node run.mjs <chrome|firefox|webkit> [caseIdPrefix]
import { mkdirSync, writeFileSync } from 'node:fs'
import { A, CASES } from './src/corpus.mjs'
import { buildSite } from './src/site.mjs'
import { withEngine } from './src/engines.mjs'
import { READER } from './src/reader.mjs'
import { CANDIDATES, NORMALIZE, buildFile, compareDeclarations, declarationsFor, pixelDiff, textsFor } from './src/candidates.mjs'
import { declarationsOf } from '../../packages/harness/src/css.ts'

const engine = process.argv[2] ?? 'chrome'
const only = process.argv[3]
mkdirSync('out', { recursive: true })
const site = buildSite()
const results = []

await withEngine(engine, site, async ({ open, version }) => {
  console.log('engine', version)
  for (const c of CASES) {
    if (only && !c.id.startsWith(only)) continue
    const url = `${A}/p/${c.id}.html`
    const live = await open(url)
    let capture, computed, shot, truth, normalized
    try {
      capture = await live.evaluate(`(${READER}).capture(false)`)
      computed = (await live.evaluate(`(${READER}).capture(true)`)).skeleton
      shot = await live.screenshot()
      truth = await live.truthSheets()
      if (truth) {
        const lists = { truth: truth.filter((t) => t.text !== undefined).map((t) => t.text) }
        for (const cand of ['S', 'R', 'RB', 'H']) lists[cand] = textsFor(capture, cand)
        normalized = await live.evaluate(`(${NORMALIZE})(${JSON.stringify(lists)})`)
      }
    } finally { await live.close() }
    const again = await open(url)
    const shot2 = await again.screenshot()
    await again.close()
    const row = { engine, id: c.id, group: c.group, control: pixelDiff(shot, shot2).differing, sheets: capture.sheets.map(({ live: _l, served, cssom, ...rest }) => ({ ...rest, servedBytes: served?.length, cssomBytes: cssom?.length })), unreadableFrames: capture.unreadableFrames, candidates: {} }
    const truthDecls = truth ? truth.flatMap((s) => (s.text === undefined ? [] : declarationsOf(s.text))) : undefined
    if (truth) row.truth = { sheets: truth.length, constructed: truth.filter((s) => s.isConstructed).length, errors: truth.filter((s) => s.error).map((s) => s.error), decls: truthDecls.length }
    for (const cand of CANDIDATES) {
      const { html, lost } = buildFile(capture, computed, cand)
      site.files.set(`${A}/p/${c.id}.${cand}.html`, { type: 'text/html', body: html })
      const tab = await open(`${A}/p/${c.id}.${cand}.html`)
      let diff
      try { diff = pixelDiff(shot, await tab.screenshot()) } finally { await tab.close() }
      const entry = { pixels: diff.differing, total: diff.total, lost, bytes: html.length }
      if (cand !== 'C') {
        if (truthDecls) {
          const d = compareDeclarations(truthDecls, declarationsFor(capture, cand))
          entry.declarations = { truth: d.truth, cand: d.cand, hit: d.hit, missing: d.missing.slice(0, 6), extra: d.extra.slice(0, 6) }
        }
        if (normalized) {
          const flat = (texts) => texts.flatMap((t) => declarationsOf(t))
          const d = compareDeclarations(flat(normalized.truth), flat(normalized[cand === 'SB' ? 'S' : cand]))
          entry.reparsed = { truth: d.truth, cand: d.cand, hit: d.hit, missing: d.missing.slice(0, 6), extra: d.extra.slice(0, 6) }
        }
        const s = compareDeclarations(declarationsFor(capture, 'S'), declarationsFor(capture, cand))
        entry.vsServed = { hit: s.hit, of: s.truth, cand: s.cand, missing: s.missing.slice(0, 6), extra: s.extra.slice(0, 6) }
      }
      row.candidates[cand] = entry
    }
    results.push(row)
    const line = CANDIDATES.map((k) => `${k}:${row.candidates[k].pixels}`).join(' ')
    console.log(c.id.padEnd(24), `ctrl=${row.control}`, line)
  }
})
writeFileSync(`out/results-${engine}${only ? `-${only}` : ''}.json`, JSON.stringify(results, null, 1))
