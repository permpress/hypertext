// Turns result files into the shares quoted in the write-up.
//   node report.mjs local results.json | node report.mjs public results.json
import { readFileSync } from 'node:fs'

const [kind, file] = process.argv.slice(2)
const data = JSON.parse(readFileSync(file, 'utf8'))
const METHODS = ['eager', 'late', 'content', 'load', 'loadNoCred']
const right = (v) => v === 'exact' || v === 'decoded text'
const pct = (n, d) => d ? `${n}/${d} (${Math.round((100 * n) / d)}%)` : '-'
const table = (head, rows) => console.log([head, head.map(() => '---'), ...rows]
  .map((r) => `| ${r.join(' | ')} |`).join('\n') + '\n')

if (kind === 'local') {
  const counted = data.rows.filter((r) => !r.skipShare)
  const groups = Map.groupBy(counted, (r) =>
    `${r.scenario} | JS ${r.javascript ? 'on' : 'off'} | cookies ${r.cookies} | ${r.durable ? 'durable' : 'default'}`)
  table(['Run', 'Cases', ...METHODS, 'any of the three, in order'], [...groups].map(([k, g]) => [
    k.replaceAll(' | ', ', '), g.length, ...METHODS.map((m) => pct(g.filter((r) => right(r[m])).length, g.length)),
    pct(g.filter((r) => right(r.eager) || right(r.content) || right(r.load)).length, g.length)]))
  const short = (v) => !v ? '-' : v === 'exact' ? 'yes' : v === 'decoded text' ? 'text'
    : v.startsWith('partial') ? 'part' : v.startsWith('differs') ? 'WRONG' : 'no'
  const base = data.rows.filter((r) => r.javascript && r.cookies === 'on' && !r.durable)
  table(['Scenario', 'Case', ...METHODS], base.map((r) => [r.scenario, r.case, ...METHODS.map((m) => short(r[m]))]))
  const why = {}
  for (const r of counted) for (const m of METHODS) if (!right(r[m])) {
    const k = `${m}: ${r[m]?.replace(/\d+\/\d+/, 'n')}`
    why[k] = (why[k] ?? 0) + 1
  }
  console.log(why)
} else {
  const ok = data.filter((r) => !r.error)
  for (const r of data.filter((r) => r.error)) console.log('failed load', r.page, r.javascript, r.cookies, r.error)
  const label = (r) => `JS ${r.javascript ? 'on' : 'off'}, cookies ${r.cookies}`
  const stat = (rows) => [rows.length,
    pct(rows.filter((x) => x.eager === 'got').length, rows.length),
    ...['late', 'content', 'load'].map((m) => pct(rows.filter((x) => x[m] === 'same').length, rows.length)),
    rows.filter((x) => x.load === 'differs').length,
    pct(rows.filter((x) => x.ladder !== 'none').length, rows.length)]
  const head = ['Resources', 'getResponseBody at load: got', 'later: same', 'getResourceContent: same',
    'loadNetworkResource: same', 'loadNetworkResource: differs', 'ladder: got']
  const groups = Map.groupBy(ok, label)
  table(['Run', 'listed', 'no body', 'load failed', ...head], [...groups].map(([k, g]) => {
    const rows = g.flatMap((r) => r.rows)
    return [k, rows.length, rows.filter((x) => x.noBody).length, rows.filter((x) => x.failedLoad && !x.noBody).length,
      ...stat(rows.filter((x) => !x.noBody && !x.failedLoad))]
  }))
  // Requests with no body to retrieve stay out of every share.
  const every = ok.flatMap((r) => r.rows).filter((x) => !x.noBody && !x.failedLoad)
  for (const [name, by] of [['Type', (x) => x.type], ['Origin', (x) => x.cross ? 'cross-origin' : 'same-origin'],
    ['Frame', (x) => x.oop ? 'out-of-process' : 'top process']]) {
    table([name, ...head], [...Map.groupBy(every, by)].map(([k, rows]) => [k, ...stat(rows)]))
  }
  table(['Page', 'Run', 'resources', 'ladder got', 'by load', 'by content', 'by network', 'none', 'frames read', 'out-of-process', 'workers', 'main text', 'sent with cookie', 'cookies stored'],
    ok.map((r) => {
      const rows = r.rows.filter((x) => !x.noBody && !x.failedLoad)
      const by = (v) => rows.filter((x) => x.ladder === v).length
      return [r.page, label(r), rows.length, pct(rows.length - by('none'), rows.length), by('getResponseBody'),
        by('getResourceContent'), by('loadNetworkResource'), by('none'), `${r.framesRead}/${r.frames}`,
        r.outOfProcessFrames, r.workers, r.mainTextLength, r.requestsSentWithCookie, r.cookiesStored]
    }))
  for (const m of ['eager', 'late', 'content', 'load']) {
    const why = {}
    for (const x of every) if (x.errors[m]) why[x.errors[m]] = (why[x.errors[m]] ?? 0) + 1
    console.log(m, Object.entries(why).sort((a, b) => b[1] - a[1]).slice(0, 8))
  }
  const none = {}
  for (const x of every.filter((x) => x.ladder === 'none')) {
    const k = `${x.type} status=${x.status} received=${x.received > 0 ? 'some' : 0} eager=${x.eager} ${x.errors.eager ?? ''}`
    none[k] = (none[k] ?? 0) + 1
  }
  console.log('unresolved', none)
}
