// Runs the Worker under `wrangler dev` (local only) with a fresh runtime per
// request, and samples the resident memory of the workerd process from outside.
import { spawn, execFileSync } from 'node:child_process'
import { createReadStream, createWriteStream } from 'node:fs'
import { appendFile, mkdir, mkdtemp, rm, stat, truncate, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir, loadavg } from 'node:os'
import { join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const dir = await mkdtemp(join(process.env.E4_WORK || tmpdir(), 'e4w-'))
const results = join(root, 'results', 'workers.jsonl')
await mkdir(join(root, 'results'), { recursive: true })
const PORT = 8799

const store = createServer(async (req, res) => {
  const file = join(dir, req.url.slice(1).replace(/[^a-z0-9.]/gi, ''))
  if (req.method === 'DELETE') { await writeFile(file, ''); res.end() }
  else if (req.method === 'POST') { try { await pipeline(req, createWriteStream(file, { flags: 'a' })); res.end() } catch { res.destroy() } } // the runtime was killed
  else pipeline(createReadStream(file), res).catch(() => res.destroy())
})
await new Promise((r) => store.listen(0, '127.0.0.1', r))
const storeUrl = `http://127.0.0.1:${store.address().port}`

const ps = () => execFileSync('ps', ['-axo', 'pid=,ppid=,rss=,comm='], { encoding: 'utf8' }).trim().split('\n').map((l) => { const m = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(.*)$/.exec(l); return { pid: +m[1], ppid: +m[2], rss: +m[3], comm: m[4] } })
function workerd(parent) {
  const all = ps(), family = new Set([parent])
  for (let grew = true; grew;) { grew = false; for (const p of all) if (family.has(p.ppid) && !family.has(p.pid)) { family.add(p.pid); grew = true } }
  return all.filter((p) => family.has(p.pid) && /workerd$/.test(p.comm))
}

async function run(params, timeout = params.cmd === 'pack' ? 400000 : 150000) {
  const env = { ...process.env, CI: 'true', WRANGLER_SEND_METRICS: 'false', CLOUDFLARE_CF_FETCH_ENABLED: 'false', WRANGLER_LOG_PATH: join(dir, 'wrangler.log') }
  delete env.CLOUDFLARE_API_TOKEN
  const child = spawn(join(root, 'node_modules/.bin/wrangler'), ['dev', '--local', '--config', join(root, 'worker/wrangler.jsonc'), '--ip', '127.0.0.1', '--port', String(PORT), '--inspector-port', '0', '--persist-to', join(dir, 'state')], { cwd: dir, env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] })
  let logs = ''
  child.stdout.on('data', (d) => { logs += d }); child.stderr.on('data', (d) => { logs += d })
  try {
    const base = `http://127.0.0.1:${PORT}/?`
    for (let i = 0; ; i++) {
      try { if ((await fetch(base + 'cmd=ping')).ok) break } catch {}
      if (i > 300) throw new Error('wrangler did not start: ' + logs.slice(-1500))
      await new Promise((r) => setTimeout(r, 100))
    }
    const procs = workerd(child.pid)
    if (!procs.length) throw new Error('no workerd process found')
    const total = () => workerd(child.pid).reduce((s, p) => s + p.rss, 0)
    const before = total()
    let peak = before, done = false
    const sampler = (async () => { while (!done) { peak = Math.max(peak, total()); await new Promise((r) => setTimeout(r, 15)) } })()
    const started = performance.now()
    let body
    try {
      const response = await fetch(base + new URLSearchParams({ ...params, store: storeUrl }), { signal: AbortSignal.timeout(timeout) })
      const text = await response.text()
      try { body = JSON.parse(text) } catch { body = { ok: false, why: `status ${response.status}: ${text.slice(0, 200)}` } }
    } catch (e) { body = { ok: false, why: String(e.cause?.code || e.name) } }
    const ms = Math.round(performance.now() - started)
    done = true; await sampler
    if (!body.ok) body.log = logs.split('\n').filter((l) => /memory|exceed|fatal|error/i.test(l)).slice(0, 3).join(' | ').replaceAll(root, '.').slice(0, 400)
    return { ...body, ms, baseMiB: Math.round(before / 1024), peakMiB: Math.round(peak / 1024), deltaMiB: Math.round((peak - before) / 1024) }
  } finally {
    const exited = new Promise((r) => child.once('exit', r))
    try { process.kill(-child.pid, 'SIGKILL') } catch {}
    await exited
  }
}

const log = async (row) => { row.load = +loadavg()[0].toFixed(1); await appendFile(results, JSON.stringify(row) + '\n'); console.log(JSON.stringify(row)) }
const MiB = 1048576
const raw = (mb) => Math.floor(mb * MiB * 0.75)

// E4_ONLY=name,name reruns some shapes without the allocation probe.
const only = process.env.E4_ONLY?.split(',')
if (!only) for (const kind of ['arraybuffer', 'string']) for (const mb of [64, 128, 256, 512, 1024]) await log({ step: 'alloc', kind, mb, ...await run({ cmd: 'alloc', mb, kind }) })

const shapes = []
for (const mb of [10, 50, 200]) {
  shapes.push({ name: `single-${mb}`, spec: { nodes: 10000, assets: 1, assetBytes: raw(mb) } })
  shapes.push({ name: `many-${mb}`, spec: { nodes: 10000, assets: Math.round(raw(mb) / (100 * 1024)), assetBytes: 100 * 1024 } })
}
for (const k of [10, 50, 100, 250, 500]) shapes.push({ name: `dom-${k}k`, spec: { nodes: k * 1000 } })

for (const { name, spec } of shapes.filter((s) => !only || only.includes(s.name))) {
  const packed = await run({ cmd: 'pack', spec: JSON.stringify(spec) })
  await log({ shape: name, step: 'pack', ...packed })
  if (!packed.ok) continue
  const outputBytes = (await stat(join(dir, 'page.html'))).size
  if (name === 'single-10') await log({ shape: name, step: 'chunk-sizes', ...await run({ cmd: 'chunks' }) })
  const modes = ['none', 'tree', 'tree-stream', 'sax', 'elide-tree', 'elide-sax']
  for (const mode of modes) await log({ shape: name, step: mode, outputBytes, ...await run({ cmd: 'verify', mode }) })
  await rm(join(dir, 'page.html'), { force: true })
}
store.close()
await rm(dir, { recursive: true, force: true })
process.exit(0)
