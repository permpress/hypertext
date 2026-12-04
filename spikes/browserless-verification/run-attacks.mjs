// Part 2: give every hand-built attack to the checker, and load each one in every browser, with the
// policy removed, as a positive control: an attack that does nothing proves nothing when rejected.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { attacks } from './src/attacks.mjs'
import { RUNNERS } from './src/browsers.mjs'
import { checkSkeleton } from './src/checker.mjs'
import { CSP_META } from './src/form.mjs'

const out = new URL('./out/attacks/', import.meta.url).pathname
mkdirSync(out, { recursive: true })
const rows = []
const files = []
for (const [i, a] of attacks().entries()) {
  const result = checkSkeleton(a.bytes, a.manifest)
  const path = join(out, `a${i}.html`)
  // What a browser would load if the file were released: placeholders left as text, the policy removed.
  writeFileSync(path, Buffer.from(a.bytes.toString('latin1').replace(CSP_META, ''), 'latin1'))
  rows.push({ i, name: a.name, source: a.source, accepted: result.ok, reason: result.reason, path })
  files.push(path)
}
const active = {}
for (const [engine, run] of Object.entries(RUNNERS)) {
  const version = await run(files, (r, file) => {
    const row = rows.find((x) => x.path === file)
    row[engine] = { requests: r.requests.length, scripts: r.scripts.length, console: r.console.filter((c) => /E7PWN|^log/.test(c)).length, dialogs: r.dialogs.length, connections: r.connections, error: r.error }
  })
  active[engine] = version
}
const isActive = (x) => x && (x.requests + x.scripts + x.console + x.dialogs + x.connections > 0)
const summary = {
  attacks: rows.length,
  accepted: rows.filter((r) => r.accepted).map((r) => r.name),
  activeInSomeBrowser: rows.filter((r) => isActive(r.chrome) || isActive(r.firefox) || isActive(r.webkit)).length,
  activeAndAccepted: rows.filter((r) => r.accepted && (isActive(r.chrome) || isActive(r.firefox) || isActive(r.webkit))).map((r) => r.name),
  byEngine: Object.fromEntries(Object.keys(RUNNERS).map((e) => [e, rows.filter((r) => isActive(r[e])).length])),
  versions: active,
}
console.log(JSON.stringify(summary, null, 1))
const reasons = {}
for (const r of rows.filter((r) => !r.accepted)) reasons[r.reason.replace(/ \(at \d+\)/, '').replace(/\d+/g, 'N')] = (reasons[r.reason.replace(/ \(at \d+\)/, '').replace(/\d+/g, 'N')] ?? 0) + 1
console.log(reasons)
writeFileSync(join(out, 'results.json'), JSON.stringify({ summary, rows }, null, 1))
