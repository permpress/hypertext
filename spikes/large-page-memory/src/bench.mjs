// node src/bench.mjs <suite> ; appends JSON lines to results/<suite>.jsonl
import { appendFile, mkdir, mkdtemp, rm, statfs } from 'node:fs/promises'
import { tmpdir, loadavg } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { measure } from './measure.mjs'

const MiB = 1048576
const results = fileURLToPath(new URL('../results/', import.meta.url))
await mkdir(results, { recursive: true })
const dir = await mkdtemp(join(process.env.E4_WORK || tmpdir(), 'e4-'))
const out = join(dir, 'page.html'), spool = join(dir, 'spool')
const suite = process.argv[2]
const log = async (row) => { row.load = +loadavg()[0].toFixed(1); await appendFile(results + suite + '.jsonl', JSON.stringify(row) + '\n'); console.log(JSON.stringify(row)) }
const median = (a) => a.length ? [...a].sort((x, y) => x - y)[a.length >> 1] : undefined

function repeated(runtime, phase, args, reps = 3, opts) {
  const runs = []
  for (let i = 0; i < reps; i++) {
    const r = measure(runtime, phase, args, opts)
    runs.push(r)
    if (!r.ok || r.ms > 8000) break
  }
  if (!runs.at(-1).ok) return runs.at(-1)
  const m = { ...runs.at(-1) }
  for (const k of ['ms', 'rssMiB', 'footMiB']) m[k] = median(runs.map((r) => r[k]))
  m.reps = runs.length
  return m
}

// Output of about `mb` MiB: base64 adds a third.
const raw = (mb) => Math.floor(mb * MiB * 0.75)
const shapes = []
for (const mb of [10, 50, 200]) {
  shapes.push({ name: `single-${mb}`, spec: { nodes: 10000, assets: 1, assetBytes: raw(mb) } })
  shapes.push({ name: `many-${mb}`, spec: { nodes: 10000, assets: Math.round(raw(mb) / (100 * 1024)), assetBytes: 100 * 1024 } })
}
shapes.push({ name: 'cssfont-50', spec: { nodes: 10000, cssAssetBytes: raw(50) } })
shapes.push({ name: 'single-50-ascii', spec: { nodes: 10000, assets: 1, assetBytes: raw(50), ascii: true } })
const dom = [10, 50, 100, 250, 500, 1000].map((k) => ({ name: `dom-${k}k`, spec: { nodes: k * 1000 } }))

const MODES = ['none', 'tree', 'tree-stream', 'sax', 'elide-tree', 'elide-tree-stream', 'elide-sax']
const need = async () => { const s = await statfs(dir); if (s.bavail * s.bsize < 600 * MiB) throw new Error('low disk') }

async function matrix(list, runtimes = ['node', 'bun']) {
  for (const runtime of runtimes) await log({ runtime, shape: 'idle', ...repeated(runtime, 'idle', {}) })
  for (const { name, spec } of list) {
    await need()
    for (const runtime of runtimes) {
      await log({ runtime, shape: name, step: 'pack', ...repeated(runtime, 'pack', { spec, spool, out }) })
      await log({ runtime, shape: name, step: 'pack-memory', ...repeated(runtime, 'pack-memory', { spec, out }) })
      // Leave a spooled output in place for the verifiers.
      measure(runtime, 'pack', { spec, spool, out })
      for (const mode of MODES) {
        const flags = runtime === 'node' ? ['--max-old-space-size=4096', '--expose-gc'] : []
        await log({ runtime, shape: name, step: mode, ...repeated(runtime, 'verify', { mode, out }, 3, { flags, timeout: 300000 }) })
      }
    }
    await rm(out, { force: true })
  }
}

const HEAPS = [16, 32, 48, 64, 96, 128, 192, 256, 384, 512, 768, 1024, 1536, 2048, 3072]
// Smallest V8 old-space cap (MiB, from HEAPS) at which Node finishes the step.
function minHeap(phase, args) {
  let lo = 0, hi = HEAPS.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    const r = measure('node', phase, args, { flags: [`--max-old-space-size=${HEAPS[mid]}`], timeout: 180000 })
    if (r.ok) hi = mid; else lo = mid + 1
  }
  return HEAPS[lo] ?? '>3072'
}

if (suite === 'resources') await matrix(shapes)
else if (suite === 'dom') await matrix(dom)
else if (suite === 'heap') {
  const pick = [...shapes, ...dom]
  for (const { name, spec } of pick) {
    await need()
    await log({ shape: name, step: 'pack', minHeapMiB: minHeap('pack', { spec, spool, out }) })
    await log({ shape: name, step: 'pack-memory', minHeapMiB: minHeap('pack-memory', { spec, out }) })
    measure('node', 'pack', { spec, spool, out })
    // The unmodified streaming modes take minutes per attempt on a 200 MiB asset; they are not searched.
    const modes = ['none', 'tree', 'tree-stream', 'sax', 'elide-tree', 'elide-tree-stream', 'elide-sax'].filter((m) => !(name === 'single-200' && (m === 'sax' || m === 'tree-stream')))
    for (const mode of modes) await log({ shape: name, step: mode, minHeapMiB: minHeap('verify', { mode, out }) })
    await rm(out, { force: true })
  }
} else if (suite === 'chunks') {
  for (const mb of [10, 50]) {
    measure('node', 'pack', { spec: { nodes: 10000, assets: 1, assetBytes: raw(mb) }, spool, out })
    for (const runtime of ['node', 'bun']) for (const chunk of [65536, 1048576, 8 * MiB, 64 * MiB]) for (const mode of ['sax', 'tree-stream']) {
      await log({ runtime, shape: `single-${mb}`, step: mode, chunk, ...measure(runtime, 'verify', { mode, out, chunk }, { flags: runtime === 'node' ? ['--max-old-space-size=4096'] : [] }) })
    }
  }
}
await rm(dir, { recursive: true, force: true })
