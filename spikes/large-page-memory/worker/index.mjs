// Local-only Worker. It spools to an object store reached over fetch (run by
// src/workers-bench.mjs), so the store's memory is outside the runtime's.
import { Buffer } from 'node:buffer'
import process from 'node:process'
import { records } from '../src/generate.mjs'
import { pack } from '../src/pack.mjs'
import { MODES } from '../src/verify.mjs'

const PART = 8 * 1024 * 1024

function remote(base) {
  const url = (key) => `${base}/${key}`
  const ok = async (r) => { if (!r.ok) throw new Error('store ' + r.status); await r.arrayBuffer() }
  const writer = async (key) => {
    await ok(await fetch(url(key), { method: 'DELETE' }))
    let parts = [], size = 0
    const flush = async () => {
      if (!size) return
      const body = Buffer.concat(parts, size)
      parts = []; size = 0
      await ok(await fetch(url(key), { method: 'POST', body }))
    }
    return {
      async write(b) { const bytes = typeof b === 'string' ? Buffer.from(b) : b; parts.push(bytes); size += bytes.length; if (size >= PART) await flush() },
      close: flush,
    }
  }
  async function* read(key) {
    const r = await fetch(url(key))
    if (!r.ok) throw new Error('store ' + r.status)
    yield* r.body
  }
  return { writer, read }
}

export default {
  async fetch(request) {
    const q = new URL(request.url).searchParams
    const cmd = q.get('cmd')
    try {
      if (cmd === 'alloc') {
        // Holds `mb` MiB at once, as touched ArrayBuffers or as flat heap strings.
        const mb = Number(q.get('mb'))
        const held = []
        for (let i = 0; i < mb; i++) {
          if (q.get('kind') === 'string') held.push(Buffer.alloc(1048576, 97 + (i % 26)).toString('latin1'))
          else held.push(new Uint8Array(1048576).fill(1))
        }
        return Response.json({ ok: true, held: held.length, memoryUsage: process.memoryUsage() })
      }
      if (cmd === 'ping') return Response.json({ ok: true })
      const store = remote(q.get('store'))
      if (cmd === 'pack') {
        const sink = await store.writer('page.html')
        await pack(records(JSON.parse(q.get('spec'))), store, sink)
        await sink.close()
        return Response.json({ ok: true })
      }
      if (cmd === 'chunks') {
        // How the runtime slices a fetched body: the parser sees these writes.
        const sizes = []
        for await (const c of store.read('page.html')) sizes.push(c.length)
        sizes.sort((a, b) => a - b)
        return Response.json({ ok: true, chunks: sizes.length, medianBytes: sizes[sizes.length >> 1], maxBytes: sizes.at(-1) })
      }
      if (cmd === 'verify') {
        const r = await MODES[q.get('mode')](store.read('page.html'))
        return Response.json({ ok: true, violations: r.violations, counts: r.counts })
      }
      return new Response('unknown', { status: 404 })
    } catch (e) {
      return Response.json({ ok: false, why: String(e && e.stack || e).slice(0, 600) })
    }
  },
}
