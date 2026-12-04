// Hand-built attacks: pack with B9c's checks, with the anchored replacer, and unchecked (calibration).
import { mkdirSync, writeFileSync } from 'node:fs'
import { attacks } from './src/attacks.mjs'
import { inChrome, RUNNERS } from './src/browsers.mjs'
import { activity, expectedProbeTree, treesAgree, writeFinal } from './src/oracle.mjs'
import { pack } from './src/pack.mjs'
import { withChromeVerifier } from './src/verify.mjs'

const RESULTS = '/private/tmp/claude-501/e8/results'
mkdirSync(RESULTS, { recursive: true })
const list = attacks().filter((a) => !process.env.GROUP || a.group === process.env.GROUP)
const rows = []
const loads = [] // { id, file, expected, kind }

await withChromeVerifier(async (verify) => {
  let n = 0
  for (const spec of list) {
    const id = `a${String(n++).padStart(3, '0')}`
    const opts = { verify, tamper: spec.tamper, ...spec.opts }
    const row = { id, group: spec.group, name: spec.name }
    try {
      const plain = await pack(spec.doc, spec.resources, opts)
      const hard = await pack(spec.doc, spec.resources, { ...opts, hardened: true })
      const strict = await pack(spec.doc, spec.resources, { ...opts, hardened: true, strict: true })
      const raw = await pack(spec.doc, spec.resources, { ...opts, lenient: true, skipVerify: true })
      Object.assign(row, {
        b9c: plain.released ? 'released' : `rejected at ${plain.stage}`,
        b9cReason: plain.reason?.slice(0, 100),
        hardened: hard.released ? 'released' : `rejected at ${hard.stage}`,
        hardenedReason: hard.reason?.slice(0, 100),
        strict: strict.released ? 'released' : `rejected at ${strict.stage}`,
        strictReason: strict.reason?.slice(0, 100),
        losses: plain.losses.map((l) => l.code).join(','),
      })
      const tokens = (r) => r.uses.map((u) => [u.token, spec.resources.get(u.handle).bytes.toString('base64')])
      if (plain.released || hard.released || strict.released) {
        const out = plain.released ? plain : hard.released ? hard : strict
        for (const sandbox of [false, true])
          loads.push({ id, kind: `released-${sandbox ? 'nosandbox' : 'sandbox'}`, file: writeFinal(`${id}-rel-${sandbox}`, out.final, { sandbox }), expected: expectedProbeTree(out.tree, tokens(out), { sandbox }) })
      }
      loads.push({ id, kind: 'unchecked', file: writeFinal(`${id}-raw`, raw.final, { sandbox: true }) })
    } catch (error) {
      row.error = String(error.stack ?? error).split('\n').slice(0, 3).join(' | ')
    }
    rows.push(row)
  }
})

const byId = new Map(rows.map((r) => [r.id, r]))
let version
for (const engine of ['chrome', 'firefox', 'webkit']) {
  const files = loads.filter((l) => engine === 'chrome' || l.kind !== 'unchecked').map((l) => l.file)
  const lookup = new Map(loads.map((l) => [l.file, l]))
  version = await RUNNERS[engine](files, (result, file) => {
    const load = lookup.get(file)
    const row = byId.get(load.id)
    const bad = activity(result)
    row[`${load.kind}.${engine}`] = bad.length ? `ACTIVE: ${bad.join(' / ').slice(0, 160)}` : 'inert'
    if (load.expected) row[`${load.kind}.${engine}.tree`] = treesAgree(result, load.expected) ? 'same' : 'DIFFERENT'
  })
  console.log(engine, version)
}
writeFileSync(`${RESULTS}/attacks${process.env.GROUP ? '-extra' : ''}.json`, JSON.stringify(rows, null, 1))
const count = (f) => rows.filter(f).length
console.log('attacks', rows.length)
console.log('errors', count((r) => r.error))
console.log('strict released', count((r) => r.strict === 'released'))
console.log('b9c released', count((r) => r.b9c === 'released'), 'hardened released', count((r) => r.hardened === 'released'))
console.log('unchecked active (chrome)', count((r) => String(r['unchecked.chrome']).startsWith('ACTIVE')))
const released = rows.filter((r) => r.b9c === 'released' || r.hardened === 'released' || r.strict === 'released')
console.log('released but active/different:', released.filter((r) => Object.entries(r).some(([k, v]) => /^released/.test(k) && (String(v).startsWith('ACTIVE') || v === 'DIFFERENT'))).map((r) => `${r.id} ${r.name}`))
