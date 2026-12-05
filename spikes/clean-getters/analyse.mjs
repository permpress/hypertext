// Usage: node analyse.mjs <engine> [detail]: summary table and optional per-attack grid from out/matrix-<engine>.json
import { readFileSync } from 'node:fs'
const engine = process.argv[2] ?? 'chrome'
import { readdirSync } from 'node:fs'
const rows = readdirSync('out').filter((f) => f.startsWith(`matrix-${engine}`)).flatMap((f) => JSON.parse(readFileSync(`out/${f}`, 'utf8')))
const configs = [...new Set(rows.map((r) => r.config))]
const attacks = [...new Set(rows.map((r) => r.attack))].filter((a) => a !== 'control')
const cell = (r) => {
  if (!r) return '-'
  const f = r.flags?.length ? '+' : ''
  if (r.status === 'true') return f ? 'T!' : 'T' // true tree; "!" = a flag was raised on a true read
  if (r.status === 'wrong') return f ? 'W+' : 'W'
  if (r.status === 'timeout') return 'H'
  return f ? 'E+' : 'E'
}
console.log(`${engine}: ${attacks.length} attacks`)
console.log('config'.padEnd(14), 'true'.padStart(5), 'wrong-silent'.padStart(13), 'wrong-flagged'.padStart(14), 'error'.padStart(6), 'hung'.padStart(5), 'flag-on-true'.padStart(13))
for (const c of configs) {
  const rs = attacks.map((a) => rows.find((r) => r.attack === a && r.config === c)).filter(Boolean)
  const n = (p) => rs.filter(p).length
  console.log(c.padEnd(14), String(n((r) => r.status === 'true')).padStart(5), String(n((r) => r.status === 'wrong' && !r.flags?.length)).padStart(13), String(n((r) => r.status === 'wrong' && r.flags?.length)).padStart(14), String(n((r) => r.status === 'error')).padStart(6), String(n((r) => r.status === 'timeout')).padStart(5), String(n((r) => r.status === 'true' && r.flags?.length)).padStart(13))
}
const ctl = configs.map((c) => `${c}=${cell(rows.find((r) => r.attack === 'control' && r.config === c))}`).join(' ')
console.log('control:', ctl)
if (process.argv[3]) {
  console.log('\nlegend: T true tree, W wrong, E error/threw, H hung, + flagged by the walker, T! true but flagged')
  console.log('attack'.padEnd(32), configs.map((c) => c.slice(0, 7).padEnd(8)).join(''))
  for (const a of attacks) console.log(a.padEnd(32), configs.map((c) => cell(rows.find((r) => r.attack === a && r.config === c)).padEnd(8)).join(''))
}
