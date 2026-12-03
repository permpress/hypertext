// Prints results/*.jsonl as compact tables.
import { readFileSync, existsSync } from 'node:fs'
const load = (n) => { const p = new URL(`../results/${n}.jsonl`, import.meta.url); return existsSync(p) ? readFileSync(p, 'utf8').trim().split('\n').map(JSON.parse) : [] }
const cell = (r) => !r ? '-' : !r.ok ? `FAIL ${r.why} (${r.rssMiB ?? '?'})` : `${r.rssMiB}/${r.footMiB} ${r.ms}ms` + (r.heapHeldMiB ? ` held=${r.heapHeldMiB}` : '') + (r.violations?.length ? ' VIOL ' + r.violations[0] : '')
for (const suite of ['resources', 'dom']) {
  const rows = load(suite)
  for (const r of rows) console.log(suite, r.runtime, r.shape.padEnd(16), (r.step || '').padEnd(18), cell(r), r.outputBytes ?? '', r.counts?.elements ?? '', r.reps ?? '', r.load)
}
for (const r of load('chunks')) console.log('chunks', r.runtime, r.shape, r.step, r.chunk, cell(r), r.load)
const heap = load('heap')
for (const s of [...new Set(heap.map((r) => r.shape))]) console.log('heap', s.padEnd(16), heap.filter((r) => r.shape === s).map((r) => `${r.step}=${r.minHeapMiB}`).join(' '))
