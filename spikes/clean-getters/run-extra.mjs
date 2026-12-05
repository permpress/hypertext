// Usage: node run-extra.mjs <polyfills|policies|perf|style|effects> <chrome|firefox|webkit>
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs'
import { withEngine } from './src/engines.mjs'
import { POLICIES, POLYFILLS, ATTACKS, BASE_BODY, pageHtml } from './src/corpus.mjs'
import * as B from './src/bundle.mjs'

const [kind, engine = 'chrome'] = process.argv.slice(2)
mkdirSync('out', { recursive: true })
const truths = JSON.parse(readFileSync('out/truth.json', 'utf8'))
const control = truths.control
const extraTruthFile = 'out/truth-extra.json'
const extraTruth = existsSync(extraTruthFile) ? JSON.parse(readFileSync(extraTruthFile, 'utf8')) : {}
const same = (v, truth = control) => {
  const t = v?.tokens
  const n = typeof v?.length === 'number' ? v.length : Array.isArray(t) ? t.length : 0
  const arr = Array.isArray(t) ? t : Array.from({ length: n }, (_, i) => t?.[i])
  return JSON.stringify(arr) === JSON.stringify(truth)
}
const flagsOf = (v) => (Array.isArray(v?.flags) ? v.flags : Array.from({ length: v?.flags?.n ?? 0 }, (_, i) => v.flags[i]))
const CONFIGS = [
  { id: 'N', run: B.naive },
  { id: 'A-late', run: B.lateA },
  { id: 'A-early', early: [B.earlyInstall], run: B.earlyA },
  { id: 'B-late', run: B.lateB },
  { id: 'B-early', early: [B.earlyInstall], run: B.earlyB },
  { id: 'C', run: B.lateC },
]
const out = []
const log = (row) => { out.push(row); console.log(JSON.stringify(row)) }

await withEngine(engine, async ({ open, version }) => {
  console.log('engine', version)
  if (kind === 'polyfills' || kind === 'policies') {
    const cases = kind === 'polyfills' ? POLYFILLS.map((p) => ({ id: p.id, html: pageHtml({ head: p.head }) })) : POLICIES.map((p) => ({ id: p.id, html: pageHtml({}), headers: p.headers }))
    for (const c of cases) {
      for (const config of CONFIGS) {
        const tab = await open({ html: c.html, headers: c.headers, early: config.early ?? [], run: config.run })
        if (engine === 'chrome' && kind === 'polyfills' && !extraTruth[c.id]) extraTruth[c.id] = await tab.truth()
        const r = await tab.walk(config.run)
        await tab.close()
        log({ kind, engine, case: c.id, config: config.id, status: r.error ? `error: ${r.error}` : same(r.value, extraTruth[c.id] ?? control) ? 'true' : 'wrong', flags: r.error ? [] : flagsOf(r.value) })
      }
    }
  }
  if (kind === 'perf') {
    const groups = 1430
    let body = ''
    for (let i = 0; i < groups; i++) body += `<div class="c${i % 7}" data-i="${i}" id="n${i}"><span>text ${i}</span><b>x</b><i>y</i></div>`
    const html = pageHtml({ body })
    const timed = (expr) => `(() => { const t = performance.now(); const r = ${expr}; return { ms: performance.now() - t, length: r.length } })()`
    const perfConfigs = [
      ...CONFIGS.map((c) => ({ ...c, run: timed(c.run) })),
      { id: 'A-late-verify', run: timed(B.lateAVerify) },
      { id: 'A-early-call', early: [B.earlyInstall], run: timed(B.earlyACall) },
      { id: 'B-late-index', run: timed(B.lateBIndex) },
      { id: 'D', isolated: true, run: timed(B.naive) },
    ]
    for (const config of perfConfigs) {
      const tab = await open({ html, early: config.early ?? [] })
      const ms = []
      let length
      let err
      for (let i = 0; i < 8; i++) {
        const r = config.isolated ? await tab.evaluateIsolated(config.run) : await tab.evaluate(config.run)
        if (r.error) { err = r.error; break }
        ms.push(r.value.ms)
        length = r.value.length
      }
      await tab.close()
      const rest = ms.slice(1).sort((a, b) => a - b)
      log({ kind, engine, config: config.id, firstMs: ms[0]?.toFixed(1), medianMs: rest[Math.floor(rest.length / 2)]?.toFixed(1), minMs: rest[0]?.toFixed(1), length, err })
    }
    // Cost of the hook itself at document start.
    const timedHook = `(() => { const t = performance.now(); ${B.earlyInstall.replace(/^\(\(\) => \{/, '(() => {')}; window.__hookMs = performance.now() - t })()`
    const tab = await open({ html: pageHtml({}), early: [timedHook] })
    const r = await tab.evaluate('window.__hookMs')
    await tab.close()
    log({ kind, engine, config: 'hook-install', ms: r.value })
  }
  if (kind === 'effects') {
    const head = "window.__seen={mo:0,load:0,added:[]};new MutationObserver(function(r){for(var i=0;i<r.length;i++){__seen.mo++;for(var j=0;j<r[i].addedNodes.length;j++)__seen.added.push(r[i].addedNodes[j].nodeName)}}).observe(document,{childList:true,subtree:true});document.addEventListener('load',function(e){__seen.load++},true);"
    const html = pageHtml({ head })
    for (const config of CONFIGS) {
      const tab = await open({ html, early: config.early ?? [] })
      const expr = `(async () => { window.__seen.mo = 0; window.__seen.load = 0; window.__seen.added = []; const r = ${config.run}; await new Promise((x) => setTimeout(x, 150)); return { seen: window.__seen, n: r.length } })()`
      const r = await tab.evaluate(expr)
      await tab.close()
      log({ kind, engine, config: config.id, result: r.error ?? r.value.seen })
    }
  }
  if (kind === 'style') {
    const attack = ATTACKS.find((a) => a.id === 'getComputedStyle')
    const html = pageHtml({ head: attack.head, body: BASE_BODY })
    const readers = {
      N: { run: "getComputedStyle(document.getElementById('p2')).getPropertyValue('display')" },
      'A-late': { run: "(() => { const gcs = window.getComputedStyle, gpv = CSSStyleDeclaration.prototype.getPropertyValue; return Reflect.apply(gpv, Reflect.apply(gcs, window, [document.getElementById('p2')]), ['display']) })()" },
      'A-early': { early: ["(() => { const gcs = window.getComputedStyle, gpv = CSSStyleDeclaration.prototype.getPropertyValue, ap = Reflect.apply, el = () => document.getElementById('p2'); Object.defineProperty(window, '__pm_style', { value: () => ap(gpv, ap(gcs, window, [el()]), ['display']) }) })()"], run: 'window.__pm_style()' },
      'B-late': { run: "(() => { const f = document.createElement('iframe'); document.documentElement.appendChild(f); const w = f.contentWindow; const r = w.Reflect.apply(w.CSSStyleDeclaration.prototype.getPropertyValue, w.Reflect.apply(w.getComputedStyle, w, [document.getElementById('p2')]), ['display']); f.remove(); return r })()" },
    }
    for (const [id, c] of Object.entries(readers)) {
      const tab = await open({ html, early: c.early ?? [] })
      const r = await tab.evaluate(c.run)
      const { root } = await tab.send('DOM.getDocument', {})
      const { nodeId } = await tab.send('DOM.querySelector', { nodeId: root.nodeId, selector: '#p2' })
      await tab.send('CSS.enable').catch(() => {})
      const { computedStyle } = engine === 'chrome' ? await tab.send('CSS.getComputedStyleForNode', { nodeId }) : { computedStyle: [] }
      await tab.close()
      log({ kind, engine, reader: id, value: r.error ?? r.value, truth: computedStyle.find((p) => p.name === 'display')?.value })
    }
  }
})
if (engine === 'chrome' && kind === 'polyfills') writeFileSync(extraTruthFile, JSON.stringify(extraTruth))
writeFileSync(`out/extra-${kind}-${engine}.json`, JSON.stringify(out))
