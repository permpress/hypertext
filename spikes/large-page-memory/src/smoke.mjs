import { tmpdir } from 'node:os'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { measure } from './measure.mjs'
const dir = await mkdtemp(join(tmpdir(), 'e4-'))
const out = join(dir, 'o.html')
for (const runtime of ['node', 'bun']) {
  console.log(runtime, measure(runtime, 'pack', { spec: { nodes: 700, assets: 3, assetBytes: 1000001, cssAssetBytes: 5000 }, spool: join(dir, 's'), out }))
  for (const mode of ['tree', 'tree-stream', 'sax', 'elide-tree', 'elide-tree-stream', 'elide-sax', 'none']) console.log(mode, JSON.stringify(measure(runtime, 'verify', { mode, out })))
}
await rm(dir, { recursive: true })
