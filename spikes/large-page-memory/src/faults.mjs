// Planted faults: which verification modes reject each one? Then a small random
// differential of tree against SAX and of tree against elide-tree.
import { Buffer } from 'node:buffer'
import { MODES } from './verify.mjs'

const A = 'A'.repeat(4096)
const big = `<img src="data:image/png;base64,${A}">`
const cases = {
  'correct file': [`<!doctype html><p>ok</p>${big}`, false],
  'script after a large asset': [`${big}<script>x()</script>`, true],
  'handler on the large asset': [`<img src="data:image/png;base64,${A}" onload="x()">`, true],
  'remote image after a large asset': [`${big}<img src="https://example.org/a.png">`, true],
  'remote url in style after asset in css': [`<style>a{src:url(data:font/woff2;base64,${A})}b{background:url(https://example.org/a)}</style>`, true],
  'handler inside srcdoc': [`<iframe srcdoc="<img src=&quot;data:image/png;base64,${A}&quot; onload=x()>"></iframe>`, true],
  'elided run hides a handler in a tag name': [`<a=;base64,${A}/onload="x()">`, true],
  'script behind style in select': ['<select><style></select><script>x()</script></style></select>', null],
  'script behind style in select, short': ['<select><style><script>x()</script></style></select>', null],
  'script behind textarea in frameset': ['<frameset><textarea></frameset></textarea><script>x()</script>', null],
  'script behind style after svg breakout': ['<svg></p><style><script>x()</script></style>', null],
  'image inside noscript': ['<noscript><img src="https://example.org/a.png"></noscript>', null],
  'handler inside noscript': ['<noscript><img src=data:, onerror=x()></noscript>', null],
}
const modes = ['tree', 'tree-stream', 'sax', 'elide-tree', 'elide-sax']
async function* chunks(s, n) { const b = Buffer.from(s); for (let i = 0; i < b.length; i += n) yield b.subarray(i, i + n) }
const verdict = async (mode, s, n = 65536) => (await MODES[mode](chunks(s, n))).violations

const table = []
for (const [name, [html, expected]] of Object.entries(cases)) {
  const row = { case: name, expected: expected === null ? 'see tree' : expected ? 'reject' : 'accept' }
  for (const mode of modes) {
    const v = await verdict(mode, html)
    // Tiny chunks exercise boundaries; the verdict must not depend on them.
    const w = await verdict(mode, html, 7)
    row[mode] = (v.length ? 'reject' : 'accept') + (Boolean(v.length) !== Boolean(w.length) ? ' (differs by chunk)' : '')
  }
  table.push(row)
}
console.log(JSON.stringify(table, null, 1))

const atoms = ['<select>', '</select>', '<option>', '<style>', '</style>', '<textarea>', '</textarea>', '<table>', '</table>', '<tr>', '<td>', '<svg>', '</svg>', '<math>', '</math>', '<mi>', '<mtext>', '<p>', '</p>', '<br>', '<frameset>', '</frameset>', '<template>', '</template>', '<title>', '</title>', '<foreignObject>', '</foreignObject>', '<annotation-xml encoding="text/html">', '</annotation-xml>', '<!--', '-->', '<![CDATA[', ']]>', '<plaintext>', '<xmp>', '</xmp>', '<noframes>', '</noframes>', '<iframe>', '</iframe>', '<mglyph>', '<body>', '<head>', '<caption>', '<font color=1>', 'x', ' ', '"', '>', '=', '/',
  '<script>', '<img src=data:, onerror=x()>', `<img src="data:a;base64,${A.slice(0, 300)}">`, `;base64,${A.slice(0, 300)}`, '<a ', '<div title="']
let seed = 7
const next = (n) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 8) % n }
const N = 100000
const diff = { documents: N, treeRejects: 0, saxMisses: 0, saxExtra: 0, elideMisses: 0, elideExtra: 0, examples: {} }
const note = (k, s) => { diff[k]++; const t = s.replaceAll('A'.repeat(300), 'A…'); if (!diff.examples[k] || t.length < diff.examples[k].length) diff.examples[k] = t }
for (let i = 0; i < N; i++) {
  let s = ''
  for (let j = 2 + next(9); j > 0; j--) s += atoms[next(atoms.length)]
  const t = (await verdict('tree', s)).length > 0
  const x = (await verdict('sax', s)).length > 0
  const e = (await verdict('elide-tree', s)).length > 0
  if (t) diff.treeRejects++
  if (t && !x) note('saxMisses', s)
  if (!t && x) note('saxExtra', s)
  if (t && !e) note('elideMisses', s)
  if (!t && e) note('elideExtra', s)
}
console.log(JSON.stringify(diff, null, 1))
