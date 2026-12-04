// Part 2d: does a repaired file read the same in all three engines, from disk? The reference is Chrome's
// file load; the loop itself used a srcdoc parse, so that is compared too.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { LIB, fileUrl, withEngine } from './src/engines.mjs'

const rep = JSON.parse(readFileSync('out/repair.json', 'utf8'))
const jobs = []
const KEEP = new Set(['split', 'wrap', 'retag-N-span', 'wrap+split+retag-N-span+drop', 'wrap+retag-N-span+drop'])
for (const r of rep) for (const [strategy, v] of Object.entries(r.repairs ?? {})) {
  if (!KEEP.has(strategy)) continue
  const file = `out/fid/${r.id}.${strategy}.html`
  if (v.status === 'converged' && existsSync(file)) jobs.push({ id: r.id, strategy, file: `${process.cwd()}/${file}`, html: v.html })
}
const READ = `${LIB}; JSON.stringify(E9.canon(document.body))`
const trees = {}
const versions = {}
for (const engine of ['chrome', 'firefox', 'webkit'])
  await withEngine(engine, async (session) => {
    versions[engine] = session.version
    for (const job of jobs) {
      const key = `${job.id}|${job.strategy}`
      try {
        const page = await session.open(fileUrl(job.file))
        ;(trees[key] ??= {})[engine] = await page.evaluate(READ)
        await page.close()
      } catch (error) {
        ;(trees[key] ??= {})[engine] = `ERR ${String(error.message).slice(0, 80)}`
      }
    }
    if (engine === 'chrome') {
      const page = await session.open('about:blank')
      await page.evaluate(LIB)
      for (const job of jobs) (trees[`${job.id}|${job.strategy}`]).srcdoc = await page.evaluate(`E9.reparse(${JSON.stringify(job.html)}).then(JSON.stringify)`)
    }
  })
const out = { versions, total: jobs.length, differ: [] }
for (const [key, t] of Object.entries(trees)) {
  const diff = ['firefox', 'webkit', 'srcdoc'].filter((e) => t[e] !== t.chrome)
  if (diff.length) out.differ.push({ key, engines: diff })
}
writeFileSync('out/cross.json', JSON.stringify(out, null, 1))
console.log(out.total, 'repaired files; differing from Chrome file load:', out.differ.length)
console.log(out.differ.slice(0, 30))
