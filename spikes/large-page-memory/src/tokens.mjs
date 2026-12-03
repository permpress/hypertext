// One large token that elision cannot shorten: text, a plain attribute value,
// a comment, or a stylesheet. Usage: node src/tokens.mjs
import { appendFile, mkdtemp, open, rm } from 'node:fs/promises'
import { tmpdir, loadavg } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { measure } from './measure.mjs'

const dir = await mkdtemp(join(process.env.E4_WORK || tmpdir(), 'e4t-'))
const out = join(dir, 'page.html')
const results = fileURLToPath(new URL('../results/tokens.jsonl', import.meta.url))
const wraps = { text: ['<pre>', '</pre>'], attribute: ['<svg><path d="', '"></path></svg>'], comment: ['<!--', '-->'], style: ['<style>/*', '*/</style>'] }
const unit = 'M 10 20 L 30 40 z '.repeat(58255) // about 1 MiB
for (const mib of [1, 10]) for (const [kind, [a, b]] of Object.entries(wraps)) {
  const f = await open(out, 'w')
  await f.write('<!doctype html>' + a)
  for (let i = 0; i < mib; i++) await f.write(unit)
  await f.write(b); await f.close()
  for (const runtime of ['node', 'bun']) for (const mode of ['tree', 'sax', 'elide-sax']) for (const chunk of [4096, 65536]) {
    const flags = runtime === 'node' ? ['--max-old-space-size=4096'] : []
    const row = { runtime, kind, mib, mode, chunk, ...measure(runtime, 'verify', { mode, out, chunk }, { flags, timeout: 120000 }), load: +loadavg()[0].toFixed(1) }
    await appendFile(results, JSON.stringify(row) + '\n')
    console.log(runtime, kind, mib, mode, chunk, row.ok ? `${row.rssMiB}/${row.footMiB} ${row.ms}ms` : row.why)
  }
}
// Smallest V8 old-space cap at which Node verifies one large token.
const heapResults = fileURLToPath(new URL('../results/tokens-heap.jsonl', import.meta.url))
for (const mib of [1, 4, 10]) for (const kind of ['text', 'attribute', 'style']) {
  const [a, b] = wraps[kind]
  const f = await open(out, 'w')
  await f.write('<!doctype html>' + a + unit.repeat(mib) + b); await f.close()
  for (const mode of ['tree', 'sax']) {
    const minHeapMiB = [16, 32, 48, 64, 96, 128, 192, 256, 384, 512, 768, 1024].find((h) => measure('node', 'verify', { mode, out }, { flags: [`--max-old-space-size=${h}`], timeout: 60000 }).ok) ?? '>1024'
    await appendFile(heapResults, JSON.stringify({ kind, mib, mode, minHeapMiB }) + '\n')
    console.log(kind, mib, mode, minHeapMiB)
  }
}
await rm(dir, { recursive: true })
