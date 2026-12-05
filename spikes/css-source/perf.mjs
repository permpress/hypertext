// Usage: node perf.mjs <chrome|firefox|webkit>
// Cost of each reading on a 1 MiB sheet (many small rules), on 2,000 rules, and on one 1 MiB rule.
import { mkdirSync, writeFileSync } from 'node:fs'
import { withEngine } from './src/engines.mjs'

const engine = process.argv[2] ?? 'chrome'
const MIB = 1024 * 1024
const manySmall = (() => { let s = '', i = 0; while (s.length < MIB) s += `.c${i++}{color:#123456;margin:1px 2px}\n`; return s.slice(0, s.lastIndexOf('}') + 1) })()
const rules2000 = Array.from({ length: 2000 }, (_, i) => `.r${i}{color:#abcdef;padding:${i % 9}px ${i % 7}px;background:url(img/x${i}.svg)}`).join('\n')
const oneBig = `.big{background:url("data:image/svg+xml;base64,${'A'.repeat(MIB - 100)}")}`
const VARIANTS = { 'one MiB, many rules': manySmall, '2,000 rules': rules2000, 'one 1 MiB rule': oneBig }

const files = new Map()
for (const [i, [name, text]] of Object.entries(Object.entries(VARIANTS))) {
  files.set(`http://a.test/css/p${i}.css`, { type: 'text/css', body: text })
  files.set(`http://a.test/p/p${i}.html`, { type: 'text/html', body: `<!doctype html><html><head><meta charset="utf-8"><style id="s">${text.replace(/<\/style/gi, '')}</style><link rel="stylesheet" href="/css/p${i}.css"></head><body><div class="c1">x</div></body></html>` })
}
const site = { respond: (u) => { const f = files.get(u); return f ? { status: 200, headers: { 'content-type': `${f.type}; charset=utf-8` }, body: f.body } : { status: 404, headers: {}, body: '' } } }

const PAGE_CODE = String.raw`(async () => {
  const call = Reflect.apply
  const lookup = (proto, name) => { for (let p = proto; p; p = Object.getPrototypeOf(p)) { const d = Object.getOwnPropertyDescriptor(p, name); if (d) return d.get } }
  const cssRules = lookup(CSSStyleSheet.prototype, 'cssRules'), ruleText = lookup(CSSRule.prototype, 'cssText'), len = lookup(CSSRuleList.prototype, 'length'), tc = lookup(Node.prototype, 'textContent')
  const sheet = document.getElementById('s').sheet
  const median = (f, n) => { const t = []; for (let i = 0; i < n; i++) { const a = performance.now(); f(); t.push(performance.now() - a) } t.sort((a, b) => a - b); return +t[t.length >> 1].toFixed(2) }
  const norm = (t) => t.replace(/url\((?:"[^"]*"|'[^']*'|[^)]*)\)/g, 'url()')
  const readServedStyle = () => call(tc, document.getElementById('s'), []).length
  const readCssom = () => { const rs = call(cssRules, sheet, []), n = call(len, rs, []), out = []; for (let i = 0; i < n; i++) out.push(call(ruleText, rs[i], [])); return out.join('\n') }
  const hybrid = () => {
    const served = call(tc, document.getElementById('s'), [])
    const p = new CSSStyleSheet(); p.replaceSync(served)
    const a = call(cssRules, p, []), b = call(cssRules, sheet, []), n = call(len, a, [])
    if (n !== call(len, b, [])) return false
    for (let i = 0; i < n; i++) if (norm(call(ruleText, a[i], [])) !== norm(call(ruleText, b[i], []))) return false
    return true
  }
  const out = { rules: call(len, call(cssRules, sheet, []), []), servedChars: readServedStyle(), cssomChars: readCssom().length }
  out.servedMs = median(readServedStyle, 7)
  out.cssomMs = median(readCssom, 7)
  out.hybridMs = median(hybrid, 5)
  out.hybridMatches = hybrid()
  const a = performance.now(); const text = await (await fetch('/css/' + document.querySelector('link').getAttribute('href').split('/').pop(), { cache: 'no-store' })).text(); out.fetchMs = +(performance.now() - a).toFixed(2); out.fetchChars = text.length
  return out
})()`

const rows = []
await withEngine(engine, site, async ({ open, version, heap }) => {
  console.log('engine', version)
  for (const [i, name] of Object.keys(VARIANTS).entries()) {
    const tab = await open(`http://a.test/p/p${i}.html`)
    try {
      const r = await tab.evaluate(PAGE_CODE)
      const row = { engine, variant: name, ...r }
      if (tab.send && engine === 'chrome') {
        const used = async () => { await tab.send('HeapProfiler.collectGarbage'); return (await tab.send('Runtime.getHeapUsage')).usedSize }
        const base = await used()
        // keep each result alive in a global while measuring, so the retained size shows
        const keep = async (expr) => { await tab.evaluate(`globalThis.__keep = ${expr}; 0`); const after = await used(); await tab.evaluate('globalThis.__keep = undefined; 0'); return after - base }
        const sheetExpr = `(() => { const call = Reflect.apply; const g = (p, n) => { for (let q = p; q; q = Object.getPrototypeOf(q)) { const d = Object.getOwnPropertyDescriptor(q, n); if (d) return d.get } }; const s = document.getElementById('s').sheet, rs = call(g(CSSStyleSheet.prototype, 'cssRules'), s, []), n = call(g(CSSRuleList.prototype, 'length'), rs, []), t = g(CSSRule.prototype, 'cssText'), out = []; for (let i = 0; i < n; i++) out.push(call(t, rs[i], [])); return out.join('\\n') })()`
        // flatten the strings so a sliced or cons string does not hide the size
        row.heapRetainedServedBytes = await keep(`document.getElementById('s').textContent.split('').length > 0 ? document.getElementById('s').textContent + ' ' : ''`)
        row.heapRetainedCssomBytes = await keep(`${sheetExpr} + ' '`)
        row.heapRetainedBothBytes = await keep(`[document.getElementById('s').textContent + ' ', ${sheetExpr} + ' ']`)
      }
      rows.push(row)
      console.log(JSON.stringify(row))
    } finally { await tab.close() }
  }
})
mkdirSync('out', { recursive: true })
writeFileSync(`out/perf-${engine}.json`, JSON.stringify(rows, null, 1))
