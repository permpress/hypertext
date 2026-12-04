// Part 3: generated pages and mutations. Stage 1 runs only the checker, on many inputs. Stage 2 loads
// what the checker accepted in the browsers, and compares each loaded tree with the checker's.
import { createHash } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { RUNNERS } from './src/browsers.mjs'
import { correctCases, makeResources } from './src/cases.mjs'
import { checkSkeleton } from './src/checker.mjs'
import { mutate, randomPage, rng, soup } from './src/gen.mjs'
import { materialize, plain } from './src/materialize.mjs'
import { PREFIX } from './src/form.mjs'
import { writePage } from './src/writer.mjs'

const arg = (name, fallback) => Number(process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1] ?? fallback)
const PAGES = arg('pages', 20000)
const MUTANTS = arg('mutants', 300000)
const SOUP = arg('soup', 200000)
const CHROME_FILES = arg('chrome', 3000)
const OTHER_FILES = arg('other', 1000)
const out = new URL('./out/fuzz/', import.meta.url).pathname
mkdirSync(out, { recursive: true })
const resources = makeResources(join(out, 'res'))

const tally = (map, key) => map.set(key, (map.get(key) ?? 0) + 1)
const reasonKey = (reason) => reason.replace(/ \(at \d+\)/, '').replace(/\d+/g, 'N').slice(0, 90)

// ---- Stage 1a: pages through the writer ------------------------------------------------------------
const seeds = []
let written = 0, writerRejected = 0, mismatched = 0, withLosses = 0, withSlots = 0, bytesTotal = 0
const lossKinds = new Map()
const corpus = []
for (let seed = 1; seed <= PAGES; seed++) {
  const page = randomPage(seed)
  const w = writePage(page, resources, { nonce: createHash('md5').update(`n${seed}`).digest('hex') })
  const c = checkSkeleton(w.bytes, w.manifest, { wantTree: true })
  written++
  bytesTotal += w.bytes.length
  if (w.losses.length) withLosses++
  for (const l of w.losses) tally(lossKinds, l.replace(/ [A-Za-z0-9:-]+ (dropped|outside)/, ' X $1').slice(0, 60))
  if (w.manifest.slots.length) withSlots++
  if (!c.ok) {
    writerRejected++
    if (writerRejected <= 10) console.log('WRITER OUTPUT REJECTED', seed, c.reason)
    continue
  }
  if (JSON.stringify(plain(c.tree.c[1]).c) !== JSON.stringify(w.intended.c)) {
    mismatched++
    if (mismatched <= 10) console.log('TREE MISMATCH', seed)
  }
  corpus.push({ seed, bytes: w.bytes, manifest: w.manifest, tree: c.tree })
}
console.log(`stage 1a: ${written} pages written, ${writerRejected} rejected by the checker, ${mismatched} whose checked tree differs from the writer's, ${withLosses} with losses, ${withSlots} with placeholders, ${(bytesTotal / written) | 0} bytes on average`)
console.log('loss kinds', [...lossKinds].sort((a, b) => b[1] - a[1]).slice(0, 8))

// ---- Stage 1b: mutations of valid files -----------------------------------------------------------
const base = [...corpus]
for (const [i, { page }] of correctCases().entries()) {
  const w = writePage(page, resources, { nonce: createHash('md5').update(`c${i}`).digest('hex') })
  const c = checkSkeleton(w.bytes, w.manifest, { wantTree: true })
  if (c.ok) base.push({ seed: `case-${i}`, bytes: w.bytes, manifest: w.manifest, tree: c.tree })
}
const r = rng(7)
const accepted = new Map()
const reasons = new Map()
let acceptedMutants = 0
for (let n = 0; n < MUTANTS; n++) {
  const source = base[r.int(base.length)]
  let bytes = source.bytes
  // Half the mutants leave the fixed start alone, so that the rest of the grammar is tested.
  const from = r.chance(0.5) ? PREFIX.length : 0
  for (let k = 1 + r.int(3); k > 0; k--) bytes = mutate(bytes, r, Math.min(from, bytes.length))
  const c = checkSkeleton(bytes, source.manifest, { wantTree: true })
  if (c.ok) {
    acceptedMutants++
    if (!bytes.equals(source.bytes)) {
      const key = createHash('sha1').update(bytes).digest('hex')
      if (!accepted.has(key)) accepted.set(key, { bytes, manifest: source.manifest, tree: c.tree, from: source.seed })
    }
  } else tally(reasons, reasonKey(c.reason))
}
console.log(`stage 1b: ${MUTANTS} mutants, ${acceptedMutants} accepted (${accepted.size} distinct and different from their source)`)
console.log('top rejection reasons', [...reasons].sort((a, b) => b[1] - a[1]).slice(0, 12))

// ---- Stage 1c: markup soup, in the body and at other places in a valid file ---------------------------
let soupAccepted = 0
const soupAcceptedFiles = new Map()
const rs = rng(11)
for (let n = 1; n <= SOUP; n++) {
  const s = soup(n)
  const where = rs.int(4)
  const text = where === 0 ? `${PREFIX}</head><body>${s}</body></html>` : where === 1 ? `${PREFIX}<style>${s}</style></head><body></body></html>` : where === 2 ? `${PREFIX}<title>${s}</title></head><body>x</body></html>` : `${PREFIX}</head><body><p title="${s}">${s}</p></body></html>`
  const bytes = Buffer.from(text)
  const c = checkSkeleton(bytes, { nonce: '0123456789abcdef0123456789abcdef', slots: [] }, { wantTree: true })
  if (c.ok) {
    soupAccepted++
    soupAcceptedFiles.set(createHash('sha1').update(bytes).digest('hex'), { bytes, manifest: { nonce: '0123456789abcdef0123456789abcdef', slots: [] }, tree: c.tree, from: `soup-${n}` })
  }
}
console.log(`stage 1c: ${SOUP} soup inputs, ${soupAccepted} accepted`)

// ---- Stage 2: the browsers --------------------------------------------------------------------------
const pool = [...corpus.slice(0, Math.floor(CHROME_FILES / 2)).map((x) => ({ ...x, kind: 'writer' })), ...[...accepted.values()].slice(0, Math.floor(CHROME_FILES / 3)).map((x) => ({ ...x, kind: 'mutant' })), ...[...soupAcceptedFiles.values()].slice(0, Math.floor(CHROME_FILES / 6)).map((x) => ({ ...x, kind: 'soup' }))]
const staged = []
for (const [i, item] of pool.entries()) {
  const path = join(out, `f${i}.html`)
  item.expected = await materialize(item.bytes, item.manifest, resources, item.tree, path)
  item.path = path
  staged.push(item)
}
const verdicts = {}
const problems = []
for (const [engine, run] of Object.entries(RUNNERS)) {
  const subset = staged.filter((_, i) => engine === 'chrome' || i % Math.max(1, Math.floor(staged.length / OTHER_FILES)) === 0)
  const stats = { files: 0, treeEqual: 0, active: 0, errors: 0, byKind: {} }
  const version = await run(subset.map((s) => s.path), (res, file) => {
    const item = subset.find((s) => s.path === file)
    const equal = !res.error && JSON.stringify(res.tree) === JSON.stringify(item.expected)
    const active = res.requests.length + res.scripts.length + res.dialogs.length + res.connections + res.console.filter((c) => !/^(error|warning|info): ?(\[JavaScript Error: "(Image corrupt|downloadable font)|$)/.test(c)).length
    stats.files++
    stats.treeEqual += equal
    stats.active += active > 0
    stats.errors += !!res.error
    const k = (stats.byKind[item.kind] ??= { files: 0, treeEqual: 0, active: 0 })
    k.files++; k.treeEqual += equal; k.active += active > 0
    if (!equal || active > 0) problems.push({ engine, kind: item.kind, from: item.from, path: file, equal, error: res.error, requests: res.requests.slice(0, 2), scripts: res.scripts.slice(0, 2), console: res.console.slice(0, 2), odd: res.odd?.slice(0, 2) })
  })
  verdicts[engine] = { version, ...stats }
  console.log(engine, JSON.stringify(verdicts[engine]))
}
console.log('problems', problems.length)
for (const p of problems.slice(0, 15)) console.log(JSON.stringify(p))
writeFileSync(join(out, 'results.json'), JSON.stringify({ pages: { PAGES, written, writerRejected, mismatched, withLosses, withSlots }, mutants: { MUTANTS, acceptedMutants, distinct: accepted.size, topReasons: [...reasons].sort((a, b) => b[1] - a[1]).slice(0, 25) }, soup: { SOUP, soupAccepted }, verdicts, problems }, null, 1))
