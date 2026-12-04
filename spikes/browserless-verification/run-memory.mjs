// Part 4: peak memory (maximum resident set size from /usr/bin/time -l), one fresh process per step,
// for the page, resource and token sizes of the large-page-memory experiment.
import { spawnSync } from 'node:child_process'
import { appendFileSync, rmSync, writeFileSync } from 'node:fs'
import { loadavg } from 'node:os'

const log = new URL('./out/memory.jsonl', import.meta.url).pathname
const script = new URL('./src/measure.mjs', import.meta.url).pathname
const spool = process.env.E7_SPOOL ?? '/private/tmp/claude-501/e7/spool'
const MiB = 1048576
const only = process.argv[2]?.split(',')
const shapes = ['single-10', 'many-10', 'single-50', 'many-50', 'single-200', 'many-200', 'nodes-10000', 'nodes-50000', 'nodes-100000', 'nodes-250000', 'nodes-500000', 'nodes-1000000', 'text-1', 'text-4', 'text-10', 'css-1', 'css-4', 'css-10'].filter((s) => !only || only.includes(s))

function run(runtime, step, shape, { heap, repeats = 1 } = {}) {
  const runs = []
  for (let i = 0; i < repeats; i++) {
    const args = [...(heap && runtime === 'node' ? [`--max-old-space-size=${heap}`] : []), script, step, shape]
    const started = Date.now()
    const done = spawnSync('/usr/bin/time', ['-l', runtime === 'node' ? process.execPath : '/Users/laudebugs/.bun/bin/bun', ...args], { encoding: 'utf8', env: { ...process.env, E7_SPOOL: spool }, maxBuffer: 1 << 26, timeout: 900_000 })
    const rss = Number(/(\d+)\s+maximum resident set size/.exec(done.stderr)?.[1] ?? 0) / MiB
    const footprint = Number(/(\d+)\s+peak memory footprint/.exec(done.stderr)?.[1] ?? 0) / MiB
    runs.push({ ok: done.status === 0, rssMiB: Math.round(rss), footMiB: Math.round(footprint), seconds: (Date.now() - started) / 1000, out: done.stdout.trim().slice(0, 80), err: done.status === 0 ? '' : done.stderr.split('\n').filter((l) => /Error|rejected|heap/i.test(l)).slice(0, 2).join(' | ') })
  }
  runs.sort((a, b) => a.rssMiB - b.rssMiB)
  return runs[Math.floor(runs.length / 2)]
}
const record = (row) => {
  appendFileSync(log, `${JSON.stringify({ ...row, load: loadavg()[0].toFixed(1) })}\n`)
  console.log(JSON.stringify(row))
}

writeFileSync(log, '')
const idle = spawnSync('/usr/bin/time', ['-l', process.execPath, '-e', '0'], { encoding: 'utf8' })
record({ runtime: 'node', step: 'idle', rssMiB: Math.round(Number(/(\d+)\s+maximum resident set size/.exec(idle.stderr)[1]) / MiB) })
const idleBun = spawnSync('/usr/bin/time', ['-l', '/Users/laudebugs/.bun/bin/bun', '-e', '0'], { encoding: 'utf8' })
record({ runtime: 'bun', step: 'idle', rssMiB: Math.round(Number(/(\d+)\s+maximum resident set size/.exec(idleBun.stderr)[1]) / MiB) })

const CAPS = [16, 32, 48, 64, 96, 128, 192, 256, 384, 512, 768, 1024, 1536, 2048]
for (const shape of shapes) {
  const big = /-(50|200)$/.test(shape) || /-1000000|-500000/.test(shape)
  record({ shape, step: 'prepare', ...run('node', 'prepare', shape) })
  for (const step of ['pack', 'check', 'insert', 'verify', 'all']) record({ runtime: 'node', shape, step, ...run('node', step, shape, { repeats: big ? 1 : 3 }) })
  record({ runtime: 'bun', shape, step: 'all', ...run('bun', 'all', shape, { repeats: big ? 1 : 3 }) })
  // The smallest V8 old-space cap at which the step finishes (`all` for pages with large resources, `check` otherwise).
  const step = /^(single|many)/.test(shape) ? 'all' : 'check'
  for (const cap of CAPS) {
    const result = run('node', step, shape, { heap: cap })
    if (result.ok) {
      record({ runtime: 'node', shape, step: `${step}-heap-cap`, minHeapMiB: cap, rssMiB: result.rssMiB })
      break
    }
  }
  rmSync(`${spool}/${shape}`, { recursive: true, force: true })
}
