// Part 1: which trees survive serialize and re-parse, in Chrome, Firefox and WebKit.
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { CASES } from './src/corpus.mjs'
import { LIB, fileUrl, withEngine } from './src/engines.mjs'

const OUT = resolve('out')
mkdirSync(`${OUT}/files`, { recursive: true })
const results = new Map(CASES.map((c) => [c.id, { id: c.id, cls: c.cls, name: c.name }]))
const versions = {}

// 1. Build each tree in Chrome, serialize, re-parse inside the page (srcdoc iframe and DOMParser).
await withEngine('chrome', async (chrome) => {
  versions.chrome = chrome.version
  const page = await chrome.open('about:blank')
  await page.evaluate(LIB)
  for (const variant of ['newlineFix', 'naive']) {
    for (const item of CASES) {
      try {
        const r = JSON.parse(await page.evaluate(`E9.runCase(${JSON.stringify(item)}, [], ${JSON.stringify({ newlineFix: variant === 'newlineFix' })}).then(JSON.stringify)`))
        const rec = results.get(item.id)
        if (variant === 'newlineFix') Object.assign(rec, { S: r.S, T: r.T, srcdocSame: r.same, domParserSame: r.sameNoScript, diffAt: r.diffAt, diffA: r.diffA, diffB: r.diffB })
        else Object.assign(rec, { naiveS: r.S, naiveSame: r.same })
      } catch (error) {
        results.get(item.id).error = String(error.message).slice(0, 200)
      }
    }
  }
})

// 2. Load the written file from disk in each engine and read the tree it holds.
const wrapper = (s) => `<!doctype html><html><head><meta charset="utf-8"><title>t</title></head><body>${s}</body></html>`
for (const item of CASES) {
  const rec = results.get(item.id)
  if (rec.S !== undefined) writeFileSync(`${OUT}/files/${item.id}.html`, wrapper(rec.S))
  if (rec.naiveS !== undefined && rec.naiveS !== rec.S) writeFileSync(`${OUT}/files/${item.id}.naive.html`, wrapper(rec.naiveS))
}
const READ = `${LIB}; JSON.stringify(E9.canon(document.body))`
for (const engine of ['chrome', 'firefox', 'webkit']) {
  await withEngine(engine, async (session) => {
    versions[engine] = session.version
    for (const item of CASES) {
      const rec = results.get(item.id)
      if (rec.S === undefined) continue
      try {
        const page = await session.open(fileUrl(`${OUT}/files/${item.id}.html`))
        const tree = await page.evaluate(READ)
        rec[`${engine}Tree`] = tree === rec.T ? '=' : tree
        rec[`${engine}Same`] = tree === rec.T
        await page.close()
        if (rec.naiveS !== undefined && rec.naiveS !== rec.S) {
          const p2 = await session.open(fileUrl(`${OUT}/files/${item.id}.naive.html`))
          rec[`${engine}NaiveSame`] = (await p2.evaluate(READ)) === rec.T
          await p2.close()
        } else rec[`${engine}NaiveSame`] = rec[`${engine}Same`]
        if (engine === 'chrome') {
          const p3 = await session.open(fileUrl(`${OUT}/files/${item.id}.html`), { noScript: true })
          rec.chromeNoScriptSame = (await p3.evaluate(READ)) === rec.T
          await p3.close()
        }
      } catch (error) {
        rec[`${engine}Error`] = String(error.message).slice(0, 200)
      }
    }
  })
}
writeFileSync(`${OUT}/catalogue.json`, JSON.stringify({ versions, results: [...results.values()] }, null, 1))
const rows = [...results.values()]
const by = Map.groupBy(rows, (r) => r.cls)
for (const [cls, list] of by) console.log(cls.padEnd(10), 'n', String(list.length).padStart(3), 'chrome same', list.filter((r) => r.chromeSame).length, 'ff', list.filter((r) => r.firefoxSame).length, 'wk', list.filter((r) => r.webkitSame).length, 'srcdoc', list.filter((r) => r.srcdocSame).length)
console.log(versions)
