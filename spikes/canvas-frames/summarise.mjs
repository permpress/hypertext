// usage: node summarise.mjs out/<file>.json  Prints one line per target and moment.
import { readFileSync } from 'node:fs'
const r = JSON.parse(readFileSync(process.argv[2], 'utf8'))
console.log(r.engine, r.mode, r.version, 'blocked', r['blocked-dpr1']?.length, r['blocked-dpr2']?.length)
for (const [kind, e] of Object.entries(r.kinds)) {
  if (e.error) console.log(kind, 'ERROR', e.error)
  const pg = e.page ? JSON.stringify(Object.fromEntries(Object.entries(e.page).filter(([, v]) => v !== undefined && v !== null))) : ''
  if (pg !== '{}') console.log(`${kind} page: ${pg}`)
  if (!Object.keys(e.targets ?? {}).length) console.log(`${kind}: no target reachable`)
  if (e.pageErrors?.length) console.log(kind, 'pageErrors', e.pageErrors)
  for (const [label, t] of Object.entries(e.targets ?? {})) {
    for (const m of ['sameTask', 'timer', 'later']) {
      const x = t[m]
      if (!x) { console.log(`${kind}/${label} ${m}: -`); continue }
      const { state, ...rest } = x
      console.log(`${kind}/${label} ${m}: ${Object.entries(rest).map(([k, v]) => `${k}=${v}`).join(' | ')}${state ? ` state=${JSON.stringify(state)}` : ''}`)
    }
    console.log(`${kind}/${label} shot: ${JSON.stringify(t.screenshot)} extra: ${JSON.stringify(t.extra)}`)
  }
}
