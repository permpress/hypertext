// One phase in one process: node|bun run-one.mjs <pack|pack-memory|verify|idle> <json>
import { open, rm, stat } from 'node:fs/promises'
import { createReadStream } from 'node:fs'
import process from 'node:process'
import { records } from './generate.mjs'
import { pack, packInMemory } from './pack.mjs'
import { fileSpool } from './node-io.mjs'
import { MODES } from './verify.mjs'

const [phase, json] = process.argv.slice(2)
const args = JSON.parse(json || '{}')
const started = performance.now()
let result = {}
if (phase === 'pack') {
  const spool = await fileSpool(args.spool)
  const file = await open(args.out, 'w')
  await pack(records(args.spec), spool, { write: (s) => file.write(s) })
  await file.close()
  await rm(args.spool, { recursive: true })
  result.outputBytes = (await stat(args.out)).size
} else if (phase === 'pack-memory') {
  const html = await packInMemory(records(args.spec))
  const file = await open(args.out, 'w')
  await file.write(html)
  await file.close()
  result.outputBytes = (await stat(args.out)).size
} else if (phase === 'verify') {
  const chunkSize = args.chunk || 64 * 1024
  const r = await MODES[args.mode](createReadStream(args.out, { highWaterMark: chunkSize }))
  result = { violations: r.violations, counts: r.counts }
  if (globalThis.gc) { globalThis.gc(); result.heapHeldMiB = +(process.memoryUsage().heapUsed / 1048576).toFixed(1) }
  if (r.held) result.held = !!r.held.childNodes
}
result.ms = Math.round(performance.now() - started)
console.log(JSON.stringify(result))
