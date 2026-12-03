// Runs one phase under /usr/bin/time -l (macOS) and returns its peak memory.
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const script = fileURLToPath(new URL('./run-one.mjs', import.meta.url))
const MiB = 1048576

export function measure(runtime, phase, args, { flags = [], timeout = 300000 } = {}) {
  const r = spawnSync('/usr/bin/time', ['-l', runtime, ...flags, script, phase, JSON.stringify(args)], { encoding: 'utf8', timeout, killSignal: 'SIGKILL', maxBuffer: 1 << 24 })
  if (r.error?.code === 'ETIMEDOUT') return { ok: false, why: `timeout ${timeout / 1000}s` }
  const rss = /(\d+)\s+maximum resident set size/.exec(r.stderr || '')
  const foot = /(\d+)\s+peak memory footprint/.exec(r.stderr || '')
  const line = (r.stdout || '').trim().split('\n').pop()
  if (r.status !== 0 || !line) {
    const why = /heap out of memory/i.test(r.stderr) ? 'heap OOM' : /Invalid string length|string longer than|Out of memory/i.exec(r.stderr)?.[0] || `exit ${r.status} ${r.signal || ''}`
    return { ok: false, why, rssMiB: rss && +(rss[1] / MiB).toFixed(0) }
  }
  return { ok: true, ...JSON.parse(line), rssMiB: +(rss[1] / MiB).toFixed(0), footMiB: foot && +(foot[1] / MiB).toFixed(0) }
}
