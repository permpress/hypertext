// Usage: node analyse.mjs  - prints the tables of the results page from out/results-*.json
import { readFileSync } from 'node:fs'
const C = ['S', 'SB', 'R', 'RB', 'H', 'C']
const data = Object.fromEntries(['chrome', 'firefox', 'webkit'].map((e) => [e, JSON.parse(readFileSync(`out/results-${e}.json`, 'utf8'))]))
console.log('cases', data.chrome.length, data.firefox.length, data.webkit.length)
console.log('controls nonzero', Object.entries(data).map(([e, r]) => [e, r.filter((x) => x.control !== 0).map((x) => x.id)]))
for (const e of Object.keys(data)) {
  console.log('\n##', e)
  for (const c of C) {
    const ok = data[e].filter((x) => x.candidates[c].pixels === 0)
    const bad = data[e].filter((x) => x.candidates[c].pixels !== 0).map((x) => `${x.id}(${x.candidates[c].pixels})`)
    console.log(c.padEnd(3), `${ok.length}/${data[e].length}`, bad.join(' '))
  }
}
console.log('\n## reparsed declaration score (chrome): cases with hit==truth and no extras')
for (const c of ['S', 'R', 'RB', 'H']) {
  const rows = data.chrome.filter((x) => x.candidates[c].reparsed)
  const full = rows.filter((x) => { const d = x.candidates[c].reparsed; return d.hit === d.truth && d.cand === d.hit })
  console.log(c, `${full.length}/${rows.length}`, rows.filter((x) => !full.includes(x)).map((x) => `${x.id}(${x.candidates[c].reparsed.hit}/${x.candidates[c].reparsed.truth}+${x.candidates[c].reparsed.cand - x.candidates[c].reparsed.hit})`).join(' '))
}
console.log('\n## strict declaration score (chrome)')
for (const c of ['S', 'SB', 'R', 'RB', 'H']) {
  const rows = data.chrome.filter((x) => x.candidates[c].declarations)
  const full = rows.filter((x) => { const d = x.candidates[c].declarations; return d.hit === d.truth && d.cand === d.hit })
  console.log(c, `${full.length}/${rows.length}`)
}
console.log('\n## served vs cssom agreement per engine: R declarations vs S (vsServed), cases fully equal')
for (const e of Object.keys(data)) {
  const rows = data[e]; const f = (c) => rows.filter((x) => { const d = x.candidates[c].vsServed; return d.hit === d.of && d.cand === d.hit }).length
  console.log(e, 'R', f('R'), 'RB', f('RB'), 'H', f('H'), 'of', rows.length)
}
console.log('\n## match flag false (served text differs from live rules) per engine')
for (const e of Object.keys(data)) console.log(e, data[e].filter((x) => x.sheets.some((s) => s.match === false)).map((x) => x.id).join(' '))
console.log('\n## readability per engine: sheets with cssomError / servedError')
for (const e of Object.keys(data)) {
  const c = {}
  for (const x of data[e]) for (const s of x.sheets) { if (s.cssomError) c[`cssom:${s.cssomError}`] = (c[`cssom:${s.cssomError}`] ?? 0) + 1; if (s.servedError) c[`served:${s.servedError}`] = (c[`served:${s.servedError}`] ?? 0) + 1 }
  console.log(e, JSON.stringify(c))
}
console.log('\n## import rule fields per engine (layer/supports)')
for (const e of Object.keys(data)) for (const id of ['import-layer', 'import-supports', 'import-media']) { const x = data[e].find((r) => r.id === id); console.log(e, id, JSON.stringify(x.sheets.filter((s) => s.kind === 'import').map((s) => [s.layer, s.supports, s.media]))) }
console.log('\n## sizes (bytes of file) chrome for big-ish: n/a')
