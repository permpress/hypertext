// Part 2b: what each repair costs visually, with the harness's own measures (text, boxes, pixels),
// against the live page: the DOM as the page holds it, built in Chrome. `asis` is what the browser's
// own parser makes of the unrepaired file, the repair that a file without ours would get.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { compare, compareBoxes, comparePixels } from '../../packages/harness/src/compare.ts'
import { watchPage } from '../../packages/harness/src/open-offline.ts'
import { documentsOf, NO_STRING } from '../../packages/harness/src/page-documents.ts'
import { decodePng } from '../../packages/harness/src/png.ts'
import { visibleText } from '../../packages/harness/src/reference.ts'
import { ELEMENT_NODE, TEXT_NODE } from '../../packages/harness/src/open-offline.ts'
import { CASES } from './src/corpus.mjs'
import { LIB, fileUrl, withChrome } from './src/engines.mjs'

const [shard = 0, shards = 1] = process.argv.slice(2).map(Number)
const ONLY = process.env.ONLY // measure only this strategy (the live page is read again)
const TAG = ONLY ? 'x' : ''
const OUT = resolve('out')
mkdirSync(`${OUT}/fid`, { recursive: true })
const collapse = (t) => t.replace(/\s+/g, ' ').trim()

// A copy of boxesOf in packages/harness/src/boxes.ts (not exported there).
function boxesOf(tree) {
  const boxes = []
  for (const { document, stringAt, boxes: boxOfNode, isShown } of documentsOf(tree)) {
    const { nodes } = document
    const kinds = new Map()
    for (const [node, placed] of boxOfNode) {
      const tag = stringAt(nodes.nodeName[node] ?? NO_STRING)
      const type = nodes.nodeType[node]
      const kind = type === TEXT_NODE ? (collapse(placed.text) === '' ? undefined : `text:${collapse(placed.text)}`) : type === ELEMENT_NODE ? `<${tag}>` : undefined
      if (kind !== undefined && placed.area > 0 && isShown(node)) kinds.set(node, kind)
    }
    const parents = new Set([...kinds.keys()].map((node) => nodes.parentIndex[node]))
    for (const [node, kind] of kinds) {
      const { x, y, width, height } = boxOfNode.get(node)
      boxes.push({ kind, x, y, width, height, isLeaf: !parents.has(node) })
    }
  }
  return boxes
}

const wrap = (s) => `<!doctype html><html><head><meta charset="utf-8"><title>t</title></head><body>${s}</body></html>`
const liveHtml = (item) =>
  item.src !== undefined
    ? wrap(item.src)
    : `<!doctype html><html><head><meta charset="utf-8"><title>t</title><script>${LIB}\ndocument.addEventListener('DOMContentLoaded', () => { for (const s of ${JSON.stringify(item.spec)}) E9.build(document, s, document.body) })</script></head><body></body></html>`

const catalogue = JSON.parse(readFileSync('out/catalogue.json', 'utf8'))
const repairs = JSON.parse(readFileSync('out/repair.json', 'utf8'))
const byId = new Map(catalogue.results.map((r) => [r.id, r]))
const items = new Map(CASES.map((c) => [c.id, c]))
const results = []
await withChrome(async ({ devTools, sinkhole }) => {
  const measure = async (file) => {
    console.log('measure', file.split('/').pop())
    const page = await Promise.race([
      watchPage(devTools, fileUrl(file), sinkhole.arrivals, { readPixels: true }),
      new Promise((_, no) => setTimeout(() => no(new Error(`measure timed out: ${file}`)), 45_000)),
    ])
    const got = { text: visibleText(page.tree), boxes: boxesOf(page.tree), pixels: decodePng(page.screenshot) }
    // watchPage leaves its tab open; closing it keeps the renderer processes from piling up.
    const { targetInfos } = await devTools.send('Target.getTargets')
    for (const { targetId, type } of targetInfos) if (type === 'page') await devTools.send('Target.closeTarget', { targetId }).catch(() => {})
    return got
  }
  const score = (ref, got) => ({ ...compare(ref.text, got.text), ...compareBoxes(ref.boxes, got.boxes, 2), ...comparePixels(ref.pixels, got.pixels, 8) })
  let at = 0
  for (const r of repairs) {
    if (!r.repairs || at++ % shards !== shard) continue
    const item = items.get(r.id)
    const entry = { id: r.id, cls: r.cls, name: r.name, scores: {} }
    try {
      writeFileSync(`${OUT}/fid/${r.id}.live.html`, liveHtml(item))
      const ref = await measure(`${OUT}/fid/${r.id}.live.html`)
      entry.refWords = ref.text.join(' ').split(/\s+/).filter(Boolean).length
      writeFileSync(`${OUT}/fid/${r.id}.asis.html`, wrap(byId.get(r.id).S))
      if (!ONLY) entry.scores.asis = score(ref, await measure(`${OUT}/fid/${r.id}.asis.html`))
      for (const [strategy, v] of Object.entries(r.repairs)) {
        if (v.status !== 'converged' || (ONLY && strategy !== ONLY)) continue
        writeFileSync(`${OUT}/fid/${r.id}.${strategy}.html`, wrap(v.html))
        entry.scores[strategy] = score(ref, await measure(`${OUT}/fid/${r.id}.${strategy}.html`))
      }
    } catch (error) {
      entry.error = String(error.message).slice(0, 200)
    }
    results.push(entry)
    if (results.length % 20 === 0) writeFileSync(`${OUT}/fidelity-${TAG}${shard}.json`, JSON.stringify(results))
  }
}, { timeLimitMs: 3_400_000 })
writeFileSync(`${OUT}/fidelity-${TAG}${shard}.json`, JSON.stringify(results, null, 1))
console.log('done', results.length)
