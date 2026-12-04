// Part 1: write each correct case, check it, insert bytes, and load the result in each browser with
// the file's policy removed. The loaded tree must equal the checker's tree and nothing may run.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { correctCases, makeResources } from './src/cases.mjs'
import { checkSkeleton } from './src/checker.mjs'
import { RUNNERS } from './src/browsers.mjs'
import { CSP_META } from './src/form.mjs'
import { verifyInsertion, writeFinal } from './src/insertion.mjs'
import { writePage } from './src/writer.mjs'

const out = new URL('./out/accept/', import.meta.url).pathname
mkdirSync(out, { recursive: true })
const resources = makeResources(join(out, 'res'))
export const plain = (n) => (typeof n === 'string' ? n : { n: n.n, a: n.a, c: n.c.map(plain) })

const rows = []
const files = []
for (const [index, { name, page }] of correctCases().entries()) {
  const written = writePage(page, resources)
  const checked = checkSkeleton(written.bytes, written.manifest, { wantTree: true })
  const path = join(out, `case-${index}.html`)
  const { skeleton = written.bytes } = {}
  await writeFinal(skeleton, written.manifest, resources, path)
  const inserted = await verifyInsertion(skeleton, written.manifest, resources, path)
  // The policy is removed from what the checker accepted, then the file is loaded.
  const final = readFileSync(path, 'utf8')
  writeFileSync(path, final.replace(CSP_META, ''))
  // The checker's tree holds placeholders; the file holds what replaced them.
  let expectedText = JSON.stringify(plain(checked.ok ? checked.tree : { n: 'html', a: [], c: [] }))
  for (const [i, slot] of written.manifest.slots.entries())
    expectedText = expectedText.replace(`PM-${written.manifest.nonce}-${i}`, readFileSync(resources[slot.resource].path).toString('base64'))
  const expected = JSON.parse(expectedText)
  expected.c[0].c = expected.c[0].c.filter((n) => !(n.n === 'meta' && n.a[0]?.[0] === 'http-equiv'))
  const bodyMatchesWriter = checked.ok && JSON.stringify(plain(checked.tree.c[1]).c) === JSON.stringify(written.intended.c)
  rows.push({ index, name, bytes: written.bytes.length, losses: written.losses.length, accepted: checked.ok, reason: checked.reason, inserted, bodyMatchesWriter, expected, path })
  files.push(path)
}
const results = { cases: rows.map(({ expected, ...r }) => r), browsers: {} }
for (const [engine, run] of Object.entries(RUNNERS)) {
  const perFile = []
  const version = await run(files, (r, file) => {
    const row = rows.find((x) => x.path === file)
    const same = r.tree && JSON.stringify(r.tree) === JSON.stringify(row.expected)
    perFile.push({ name: row.name, treeEqual: !!same, requests: r.requests.length, scripts: r.scripts.length, console: r.console.length, consoleText: r.console.slice(0, 3), dialogs: r.dialogs.length, connections: r.connections, odd: r.odd?.length ?? 0, mode: r.mode, error: r.error })
  })
  results.browsers[engine] = { version, perFile }
  console.log(engine, version, 'tree equal:', perFile.filter((p) => p.treeEqual).length, '/', perFile.length, 'active:', perFile.filter((p) => p.requests + p.scripts + p.console + p.dialogs + p.connections > 0).length)
}
console.log('accepted', rows.filter((r) => r.accepted).length, '/', rows.length, 'inserted ok', rows.filter((r) => r.inserted).length, 'writer==checker body', rows.filter((r) => r.bodyMatchesWriter).length)
for (const r of rows.filter((r) => !r.accepted || !r.bodyMatchesWriter)) console.log('PROBLEM', r.name, r.reason)
writeFileSync(join(out, 'results.json'), JSON.stringify(results, null, 1))
