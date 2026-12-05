// Builds the markdown matrix from out/*.json. Usage: node report.mjs
import { readFileSync, existsSync } from 'node:fs'
const out = process.env.OUT ?? '/private/tmp/claude-501/c8a/out'
const designs = ['N', 'F', 'P', 'P-nopref', 'P2', 'PF']
const data = Object.fromEntries(designs.filter((d) => existsSync(`${out}/${d}.json`)).map((d) => [d, JSON.parse(readFileSync(`${out}/${d}.json`))]))
const ids = [...new Set(Object.values(data).flatMap((d) => d.results.map((r) => r.id)))]
const sym = (r) => (!r ? '' : r.cell === 'reached' ? 'REACHED' : r.cell === 'blocked' ? 'blocked' : r.cell === 'public-decoy' ? 'public' : r.cell)
console.log(`| Case | ${designs.join(' | ')} |\n|---|${designs.map(() => '---').join('|')}|`)
for (const id of ids) {
  const g = Object.values(data).flatMap((d) => d.results).find((r) => r.id === id)?.group
  console.log(`| ${id} (${g}) | ${designs.map((d) => sym(data[d]?.results.find((r) => r.id === id))).join(' | ')} |`)
}
