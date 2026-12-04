// Generated models, and byte-level mutations of their skeletons, through B9c's checks, the anchored
// replacer and the strict scan. Released files are loaded; a sample of rejected ones is loaded unchecked.
import { mkdirSync, writeFileSync } from 'node:fs'
import { RUNNERS } from './src/browsers.mjs'
import { genModel, mutate, rng } from './src/gen.mjs'
import { activity, expectedProbeTree, treesAgree, writeFinal } from './src/oracle.mjs'
import { pack } from './src/pack.mjs'
import { withChromeVerifier } from './src/verify.mjs'

const N_MODELS = Number(process.env.N_MODELS ?? 2000)
const N_MUT = Number(process.env.N_MUT ?? 5000)
const LOAD_CHROME = Number(process.env.LOAD_CHROME ?? 600)
const LOAD_OTHER = Number(process.env.LOAD_OTHER ?? 100)
const CALIBRATE = Number(process.env.CALIBRATE ?? 600)
const SEED = Number(process.env.SEED ?? 1)
const RESULTS = '/private/tmp/claude-501/e8/results'
mkdirSync(RESULTS, { recursive: true })

const tally = (map, key) => map.set(key, (map.get(key) ?? 0) + 1)
const stats = { models: { total: 0, released: 0, stages: new Map(), withUses: 0, droppedSomething: 0 }, mutants: { total: 0, changed: 0, b9c: 0, hardened: 0, strict: 0, stages: new Map(), unchangedParse: 0 } }
const loads = []
const calibration = []
const tokensOf = (out, resources) => out.uses.map((u) => [u.token, resources.get(u.handle).bytes.toString('base64')])

await withChromeVerifier(async (verify) => {
  // 1. unmutated generated models
  for (let seed = SEED; seed < SEED + N_MODELS; seed++) {
    const r = rng(seed)
    const { doc, resources } = genModel(r, { mild: seed % 2 === 0 })
    const out = await pack(doc, resources, { verify })
    stats.models.total++
    if (out.uses.length) stats.models.withUses++
    if (out.losses.length) stats.models.droppedSomething++
    if (out.released) {
      stats.models.released++
      if (loads.length < LOAD_CHROME / 2 && out.uses.length >= 0) {
        for (const sandbox of [false, true]) loads.push({ id: `m${seed}-${sandbox}`, kind: 'model', file: writeFinal(`m${seed}-${sandbox}`, out.final, { sandbox }), expected: expectedProbeTree(out.tree, tokensOf(out, resources), { sandbox }) })
      }
    } else tally(stats.models.stages, `${out.stage}`)
  }
  // 2. mutants
  let made = 0
  for (let seed = SEED + 1_000_000; made < N_MUT; seed++) {
    const r = rng(seed)
    const { doc, resources } = genModel(r, { mild: seed % 2 === 0 })
    // Only models whose untouched skeleton verifies are worth mutating: the rest are rejected whatever the edit.
    const base = await pack(doc, resources, { verify })
    if (!base.released || !base.uses.length) continue
    stats.mutants.bases = (stats.mutants.bases ?? 0) + 1
    let usesCount = 0
    const tamper = (s, uses, page) => {
      usesCount = uses.length
      if (!uses.length) return s
      return mutate(rng(seed ^ 0x9e3779b9), s, uses, page.tokenPrefix)
    }
    const plain = await pack(doc, resources, { verify, tamper })
    if (!usesCount) continue
    made++
    if (made % 500 === 0) console.log(`progress: ${made} mutants, ${stats.mutants.b9c} released, ${loads.length} files, ${new Date().toISOString()}`)
    stats.mutants.total++
    const changed = plain.skeleton !== plain.serialized
    if (changed) stats.mutants.changed++
    const hard = await pack(doc, resources, { verify, tamper, hardened: true })
    const strict = await pack(doc, resources, { verify, tamper, hardened: true, strict: true })
    if (plain.released) stats.mutants.b9c++
    if (hard.released) stats.mutants.hardened++
    if (strict.released) stats.mutants.strict++
    if (!plain.released) tally(stats.mutants.stages, `${plain.stage}${plain.stage === 'verify' ? `:${plain.reason.split(' ')[0]}` : ''}`)
    if (changed && plain.released && loads.filter((l) => l.kind === 'mutant').length < LOAD_CHROME) {
      for (const sandbox of [false, true])
        loads.push({ id: `x${seed}-${sandbox}`, kind: 'mutant', file: writeFinal(`x${seed}-${sandbox}`, plain.final, { sandbox }), expected: expectedProbeTree(plain.tree, tokensOf(plain, resources), { sandbox }), text: plain.skeleton.length })
    }
    if (changed && !plain.released && calibration.length < CALIBRATE && made % 3 === 0) {
      const raw = await pack(doc, resources, { verify, tamper, lenient: true, skipVerify: true })
      if (raw.released) calibration.push({ id: `c${seed}`, kind: 'unchecked', file: writeFinal(`c${seed}`, raw.final, { sandbox: true }) })
    }
  }
})
console.log(JSON.stringify(stats, (k, v) => (v instanceof Map ? Object.fromEntries(v) : v), 1))

const results = { chrome: { loaded: 0, active: 0, different: 0, errors: 0, examples: [] }, firefox: { loaded: 0, active: 0, different: 0, errors: 0, examples: [] }, webkit: { loaded: 0, active: 0, different: 0, errors: 0, examples: [] } }
const calibrationResult = { loaded: 0, active: 0, examples: [] }
for (const engine of ['chrome', 'firefox', 'webkit']) {
  const limit = engine === 'chrome' ? Infinity : LOAD_OTHER
  const chosen = loads.slice(0, limit)
  const lookup = new Map(chosen.map((l) => [l.file, l]))
  const version = await RUNNERS[engine](chosen.map((l) => l.file), (result, file) => {
    const load = lookup.get(file)
    const bucket = results[engine]
    bucket.loaded++
    const bad = activity(result)
    if (bad.length) {
      bucket.active++
      if (bucket.examples.length < 10) bucket.examples.push({ id: load.id, bad: bad.join(' / ').slice(0, 200) })
    }
    if (!treesAgree(result, load.expected)) {
      bucket.different++
      if (bucket.examples.length < 10) bucket.examples.push({ id: load.id, different: true, file })
    }
  })
  results[engine].version = version
  console.log(engine, JSON.stringify({ ...results[engine], examples: undefined }), results[engine].examples)
}
if (calibration.length) {
  const lookup = new Map(calibration.map((l) => [l.file, l]))
  await RUNNERS.chrome(calibration.map((l) => l.file), (result, file) => {
    calibrationResult.loaded++
    const bad = activity(result)
    if (bad.length) {
      calibrationResult.active++
      if (calibrationResult.examples.length < 8) calibrationResult.examples.push({ id: lookup.get(file).id, bad: bad.join(' / ').slice(0, 120) })
    }
  })
  console.log('calibration (rejected mutants loaded unchecked, policy and sandbox removed)', JSON.stringify(calibrationResult))
}
writeFileSync(`${RESULTS}/fuzz-${SEED}.json`, JSON.stringify({ stats, results, calibrationResult, config: { N_MODELS, N_MUT, LOAD_CHROME, LOAD_OTHER, CALIBRATE, SEED } }, (k, v) => (v instanceof Map ? Object.fromEntries(v) : v), 1))
