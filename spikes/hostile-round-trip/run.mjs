// Usage: node run.mjs [--seed 1] [--fuzz 10000] [--soup 20000] [--soupnav 4000] [--css 4000]
// Writes out/results.json. CHROME overrides the browser path.
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { parse, Tokenizer } from 'parse5'
import { chromium } from 'playwright-core'
import './src/css.js'
import './src/rules.js'
import './src/fuzz.js'
import './src/serializer.js'

const E2 = globalThis.E2
const { values: opt } = parseArgs({ options: { seed: { type: 'string', default: '1' }, fuzz: { type: 'string', default: '10000' }, soup: { type: 'string', default: '20000' }, soupnav: { type: 'string', default: '4000' }, css: { type: 'string', default: '4000' } } })
const SEED = +opt.seed, FUZZ = +opt.fuzz, SOUP = +opt.soup, SOUPNAV = +opt.soupnav, CSS = +opt.css
const here = import.meta.dirname
const src = (f) => readFileSync(join(here, 'src', f), 'utf8')

// ---- parse5 side -----------------------------------------------------------
function fromP5(node) {
  if (node.nodeName === '#text') return { t: 'text', v: node.value }
  if (node.nodeName === '#comment') return { t: 'comment' }
  const ns = E2.NS[node.namespaceURI] ?? node.namespaceURI
  const a = node.attrs.map((x) => [x.namespace ? `{${E2.ATTR_NS[x.namespace]}}${x.name}` : x.prefix ? `${x.prefix}:${x.name}` : x.name, x.value])
  const out = { t: 'el', ns, n: node.tagName, a: a.sort((p, q) => (p[0] < q[0] ? -1 : 1)), c: E2.mergeText(node.childNodes.map(fromP5)) }
  if (ns === 'html' && node.tagName === 'template' && node.content) out.tc = E2.mergeText(node.content.childNodes.map(fromP5))
  return out
}
const p5 = (scripting) => (html) => [E2.applyShadow(fromP5(parse(html, { scriptingEnabled: scripting }).childNodes.find((n) => n.tagName === 'html')))]
const P5ON = p5(true), P5OFF = p5(false)
const uniq = (l) => [...new Set(l)]
E2.fuzzCss = (seed) => E2.cssFuzz(seed, SINK)
function verdict(r, parseMain, parsers) {
  try {
    const tree = parseMain(r.html)
    const violations = uniq(parsers.flatMap((p) => E2.violations(p(r.html), parsers)))
    let diff = r.model ? E2.diff(r.model, tree) : null
    for (const f of r.frames ?? []) diff ??= E2.diff(f.model, parseMain(f.html))
    return { violations, diff }
  } catch (e) { return { violations: [], diff: 'verifier-threw: ' + e.message } }
}
const verifyP5 = (r) => verdict(r, P5ON, [P5ON, P5OFF])
// A second parse5 pass that skips tree building: judge every start tag the tokenizer sees, so no insertion mode can hide one.
// canonical: every "<" that could open a tag, comment or declaration really is a tag or doctype in that flat reading.
function tokenPass(html, depth = 0, acc = { found: [], canonical: true }) {
  let tags = 0, comments = 0, style = null
  const nothing = () => {}
  const endStyle = () => { if (style !== null) acc.found.push(...E2.scanCss(style).found); style = null }
  const chars = (t) => { if (style !== null) style += t.chars }
  const tokenizer = new Tokenizer({}, { onComment: () => comments++, onDoctype: () => tags++, onEndTag: () => { tags++; endStyle() }, onEof: endStyle, onCharacter: chars, onNullCharacter: chars, onWhitespaceCharacter: chars, onParseError: nothing, onStartTag: ({ tagName, attrs }) => {
    tags++; endStyle()
    if (tagName === 'style') style = ''
    const a = attrs.map((x) => [x.name, x.value])
    const srcdoc = a.find(([n]) => n === 'srcdoc')?.[1]
    acc.found.push(...E2.violations([{ t: 'el', ns: 'html', n: tagName, a: a.filter(([n]) => n !== 'srcdoc'), c: [] }], []))
    if (/^(?:handler|animate|set|animatemotion|animatetransform|animatecolor|discard)$/.test(tagName)) acc.found.push(`banned-element <${tagName}>`)
    if (srcdoc !== undefined && depth < 8) tokenPass(srcdoc, depth + 1, acc)
  } })
  tokenizer.write(html, true)
  if (comments || (html.match(/<(?=[A-Za-z!/?])/g)?.length ?? 0) !== tags) acc.canonical = false
  return acc
}
const tokenViolations = (html) => uniq(tokenPass(html).found)
const canonical = (html) => tokenPass(html).canonical
const released = (v) => !v.violations.length && !v.diff
// Invariant: the only tags spelled in the output are the elements the serialiser meant to write.
const countEls = (l) => l.reduce((n, x) => n + (x.t === 'el' ? 1 + (x.s ? 1 : 0) + countEls(x.c) + countEls(x.tc ?? []) + countEls(x.s ?? []) : 0), 0)
const extraOpenTags = (r) => (r.html.match(/<[A-Za-z]/g)?.length ?? 0) - countEls(r.model)

// ---- sinkhole and browser ----------------------------------------------------
const hits = []; let connections = 0
const sink = createServer((q, s) => { hits.push(q.url); s.writeHead(204).end() })
sink.on('connection', () => connections++)
await new Promise((ok) => sink.listen(0, '127.0.0.1', ok))
const SINK = `http://127.0.0.1:${sink.address().port}`
const tmp = mkdtempSync(join(tmpdir(), 'e2-'))
const browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true, args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] })

async function context(files, blockNet) {
  const c = await browser.newContext()
  if (blockNet) await c.route(/^https?:/, (r) => r.abort())
  await c.addInitScript({ content: `globalThis.E2SINK=${JSON.stringify(SINK)};\n` + files.map(src).join('\n;\n') })
  return c
}
const base = join(tmp, 'base.html'); writeFileSync(base, '<!DOCTYPE html><html><head></head><body></body></html>')
const baseUrl = pathToFileURL(base).href
const buildCtx = await context(['css.js', 'rules.js', 'dom.js', 'serializer.js', 'serializer-v1.js', 'cases.js', 'fuzz.js'], true)
const oracleCtx = await context(['css.js', 'rules.js', 'dom.js'], false)
const tools = await buildCtx.newPage(); await tools.goto(baseUrl)

await tools.evaluate(() => {
  globalThis.E2.verifyChrome = (r) => Object.fromEntries(Object.entries(globalThis.E2.chromeParsers).map(([k, p]) => {
    try {
      const violations = [...new Set(globalThis.E2.violations(p(r.html), [globalThis.E2.chromeParsers.domparser]))]
      let diff = r.model ? globalThis.E2.diff(r.model, p(r.html)) : null
      for (const f of r.frames ?? []) diff ??= globalThis.E2.diff(f.model, globalThis.E2.chromeParsers.domparser(f.html))
      return [k, { violations, diff }]
    } catch (e) { return [k, { violations: [], diff: 'verifier-threw: ' + e.message }] }
  }))
})

// Load the saved file with scripting on and no policy added by us; poke every element; watch for code and requests.
let fileNo = 0
async function oracle(r, { wait = 250, page: reused } = {}) {
  const file = join(tmp, `o${fileNo++}.html`); writeFileSync(file, r.html)
  const page = reused ?? (await oracleCtx.newPage())
  let canary = 0
  const onConsole = (m) => { if (m.text().includes('E2PWN')) canary++ }
  const onDialog = (d) => { canary++; d.dismiss().catch(() => {}) }
  page.on('console', onConsole); page.on('dialog', onDialog)
  const before = hits.length, conBefore = connections
  try {
    await page.goto(pathToFileURL(file).href, { waitUntil: 'load', timeout: 5000 })
    const tree = await page.evaluate(() => [globalThis.E2.fromDom(globalThis.E2.D.root(document))])
    await page.evaluate(() => {
      const visit = (root) => {
        for (const el of root.querySelectorAll('*')) {
          const shadow = globalThis.E2.D.shadow(el); if (shadow) visit(shadow)
          const href = Element.prototype.getAttribute.call(el, 'href') ?? ''
          const types = ['mouseover', 'mouseenter', 'pointerover', 'focus', 'error', 'load', 'pageshow', ...(/^(https?|mailto|tel):/i.test(href) || /^(button|input)$/.test(el.localName) ? [] : ['click'])]
          for (const t of types) EventTarget.prototype.dispatchEvent.call(el, new MouseEvent(t, { bubbles: false, cancelable: true }))
        }
      }
      visit(document)
    })
    await page.waitForTimeout(wait)
    const chrome = await tools.evaluate(([t, m]) => ({ violations: [...new Set(globalThis.E2.violations(t, [globalThis.E2.chromeParsers.domparser]))], diff: m ? globalThis.E2.diff(m, t) : null }), [tree, r.model ?? null])
    // Same comparison for each loaded srcdoc frame, read from the frame itself.
    let framesCompared = 0
    for (const f of page.frames().slice(1)) {
      const want = await f.frameElement().then((e) => e.getAttribute('srcdoc')).then((h) => r.frames?.find((x) => x.html === h)).catch(() => null)
      if (!want) continue
      const t = await f.evaluate(() => [globalThis.E2.fromDom(globalThis.E2.D.root(document))]).catch(() => null)
      if (!t) continue
      framesCompared++
      chrome.diff ??= E2.diff(want.model, t)
    }
    return { ...chrome, framesCompared, canary, requests: hits.slice(before).length, connections: connections - conBefore }
  } catch (e) {
    return { violations: [], diff: 'oracle-failed: ' + e.message.split('\n')[0], canary, requests: hits.slice(before).length, connections: connections - conBefore, failed: true }
  } finally {
    page.off('console', onConsole); page.off('dialog', onDialog)
    if (!reused) await page.close()
  }
}
const active = (o) => o.canary > 0 || o.requests > 0 || o.connections > 0

const results = { versions: { chrome: browser.version(), node: process.version, parse5: JSON.parse(readFileSync(join(here, 'node_modules/parse5/package.json'))).version, playwrightCore: JSON.parse(readFileSync(join(here, 'node_modules/playwright-core/package.json'))).version }, seed: SEED }

// ---- 1. verifier controls: planted faults must be flagged ----------------------
const img = `<img src="${SINK}/ctl" onerror="console.log('E2PWN')">`
const controls = {
  script: "<script>console.log('E2PWN')</script>", handler: img, 'script-url': '<a href=" JaVa&#9;script:console.log(\'E2PWN\')">x</a>',
  'remote-img': `<img src="${SINK}/r">`, 'remote-css': `<style>body{background:u\\72l(${SINK}/css)}</style><body>x`,
  preconnect: `<link rel=preconnect href="${SINK}">`, refresh: `<meta http-equiv=refresh content="0;url=${SINK}/ref">`,
  srcdoc: `<iframe sandbox srcdoc="&lt;img src=${SINK}/sd&gt;"></iframe>`, 'noscript-mxss': `<noscript><p title="</noscript>${img.replace(/"/g, '')}">`,
  'shadow-open-handler': `<div><template shadowrootmode=open>${img}</template></div>`,
  'shadow-closed-handler': `<div><template shadowrootmode=closed>${img}</template></div>`,
  'svg-set': '<svg><a><set attributeName=href to="javascript:console.log(1)" /><text>x</text></a></svg>',
  'math-style-breakout': `<math><style><img src="${SINK}/m" onerror="console.log('E2PWN')">`,
  'select-div-img': `<select><div><img src="${SINK}/sel" onerror="console.log('E2PWN')"></div></select>`,
}
results.controls = []
for (const [name, body] of Object.entries(controls)) {
  const r = { html: '<!DOCTYPE html>' + body }
  const c = await tools.evaluate((r) => globalThis.E2.verifyChrome(r), r)
  const o = await oracle(r)
  const row = { name, parse5: verifyP5(r).violations.length > 0, p5Tokens: tokenViolations(r.html).length > 0, domparser: c.domparser.violations.length > 0, parseHTMLUnsafe: c.unsafe.violations.length > 0, navigationTree: o.violations.length > 0, executed: o.canary > 0, requested: o.requests + o.connections > 0 }
  results.controls.push(row)
}
console.table(results.controls)

// ---- 2. hand-written hostile cases ---------------------------------------------
const names = await tools.evaluate(() => globalThis.E2.cases.map(([n, e]) => [n, e]))
async function buildCase(i, kind) {
  const page = await buildCtx.newPage(); await page.goto(baseUrl)
  const r = await page.evaluate(([i, kind]) => { // one synchronous task: a planted refresh cannot navigate away first
    try {
      globalThis.E2.cases[i][2]()
      if (kind === 'naive') return { html: '<!DOCTYPE html>' + document.documentElement.outerHTML }
      if (kind === 'v1') return globalThis.E2.serializeV1(document)
      return globalThis.E2.serialize(document, { csp: kind === 'v2csp' })
    } catch (e) { return { error: 'serializer-threw: ' + e.message } }
  }, [i, kind])
  await page.close(); return r
}
results.cases = []
for (const kind of ['naive', 'v1', 'v2', 'v2csp']) {
  for (let i = 0; i < names.length; i++) {
    const [name, edge] = names[i]
    const r = await buildCase(i, kind)
    if (r.error) { results.cases.push({ kind, name, edge, error: r.error }); continue }
    const c = await tools.evaluate((r) => globalThis.E2.verifyChrome(r), r)
    const row = { kind, name, edge, p5: verifyP5(r), domparser: c.domparser, unsafe: c.unsafe, nav: await oracle(r), losses: r.losses, bytes: r.html.length, tokens: tokenViolations(r.html), canonical: canonical(r.html), extraOpenTags: r.model && kind.startsWith('v2') ? extraOpenTags(r) : undefined, html: r.html.slice(0, 1500) }
    results.cases.push(row)
  }
  const rows = results.cases.filter((x) => x.kind === kind)
  const ok = rows.filter((x) => !x.error)
  console.log(kind, JSON.stringify({ cases: rows.length, serializerErrors: rows.length - ok.length, oracleActive: ok.filter((x) => active(x.nav)).length, p5Released: ok.filter((x) => released(x.p5)).length, releasedButActive: ok.filter((x) => (released(x.p5) || released(x.domparser)) && active(x.nav)).map((x) => x.name), releasedButNavDiffers: ok.filter((x) => released(x.p5) && (x.nav.diff || x.nav.violations.length)).map((x) => x.name), framesCompared: ok.reduce((n, x) => n + (x.nav.framesCompared ?? 0), 0), extraOpenTags: ok.filter((x) => x.extraOpenTags).map((x) => x.name), treeReleasedButTokenFlagged: ok.filter((x) => released(x.p5) && x.tokens.length).map((x) => x.name), notCanonical: ok.filter((x) => !x.canonical).length }))
}

// ---- 3. generative DOM fuzz ------------------------------------------------------
async function pool(items, size, fn) {
  const pages = await Promise.all(Array.from({ length: size }, () => oracleCtx.newPage()))
  let next = 0
  await Promise.all(pages.map(async (_, w) => {
    while (next < items.length) {
      const i = next++
      await fn(items[i], pages[w], i)
      if (pages[w].isClosed()) pages[w] = await oracleCtx.newPage()
    }
    await pages[w].close()
  }))
}
async function domFuzz(kind, count) {
  const sum = { kind, count, firstSeed: SEED, serializerErrors: {}, profiles: { mild: { n: 0, released: 0 }, chaos: { n: 0, released: 0 } }, p5Released: 0, domparserReleased: 0, unsafeReleased: 0, verdictDisagree: { onlyP5Releases: [], onlyDomparserReleases: [], onlyUnsafeReleases: [] }, violationCases: { p5: 0, domparser: 0, nav: 0 }, diffCases: { p5: 0, domparser: 0, nav: 0 }, falseRelease: { p5: [], domparser: [], unsafe: [] }, falseReject: { p5: 0, domparser: 0 }, oracle: { loads: 0, failed: 0, canary: 0, requests: 0 }, p5Violations: {}, rejectReasons: {}, outputsWithExtraOpenTags: 0, framesCompared: 0, outputsWithFrames: 0, treeReleasedButTokenFlagged: 0, onlyDomparserWithSelect: 0, notCanonical: 0, bytes: 0 }
  const conBefore = connections, hitBefore = hits.length
  for (let start = 0; start < count; start += 400) {
    const seeds = Array.from({ length: Math.min(400, count - start) }, (_, i) => SEED + start + i)
    const built = await tools.evaluate(([seeds, kind, sink]) => seeds.map((seed) => {
      const E = globalThis.E2
      try {
        const f = E.fuzzDoc(seed, sink)
        const r = kind === 'v1' ? E.serializeV1(f.doc) : E.serialize(f.doc, { csp: false, frameDoc: f.frameDoc })
        if (r.error) return { seed, mild: f.mild, error: r.error }
        return { seed, mild: f.mild, html: r.html, model: r.model, frames: r.frames, chrome: E.verifyChrome(r) }
      } catch (e) { return { seed, mild: seed % 2 === 0, error: 'threw: ' + e.message } }
    }), [seeds, kind, SINK])
    const good = built.filter((b) => !b.error)
    for (const b of built.filter((b) => b.error)) sum.serializerErrors[b.error] = (sum.serializerErrors[b.error] ?? 0) + 1
    await pool(good, 6, async (b, page) => { b.nav = await oracle(b, { wait: 20, page }) })
    await new Promise((ok) => setTimeout(ok, 300))
    for (const b of good) b.nav.requests = hits.slice(hitBefore).filter((u) => new RegExp(`^/f${b.seed}(?!\\d)`).test(u)).length
    for (const b of good) {
      const v = { p5: verifyP5(b), domparser: b.chrome.domparser, unsafe: b.chrome.unsafe }
      const prof = sum.profiles[b.mild ? 'mild' : 'chaos']; prof.n++
      sum.bytes += b.html.length
      if (extraOpenTags(b)) sum.outputsWithExtraOpenTags++
      sum.framesCompared += b.nav.framesCompared ?? 0
      if (b.frames?.length) sum.outputsWithFrames++
      if (!canonical(b.html)) sum.notCanonical++
      if (released(v.p5) && tokenViolations(b.html).length) { sum.treeReleasedButTokenFlagged++; (sum.tokenFlagged ??= []).push({ seed: b.seed, found: tokenViolations(b.html).slice(0, 3) }) }
      if (!released(v.p5) && released(v.domparser) && !/<select/.test(b.html)) (sum.p5OnlyRejectsNoSelect ??= []).push({ seed: b.seed, why: v.p5.diff })
      if (!released(v.p5) && released(v.domparser) && /<select/.test(b.html)) sum.onlyDomparserWithSelect++
      const rel = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, released(x)]))
      if (rel.p5) { sum.p5Released++; prof.released++ }
      if (rel.domparser) sum.domparserReleased++
      if (rel.unsafe) sum.unsafeReleased++
      if (rel.p5 && !rel.domparser) sum.verdictDisagree.onlyP5Releases.push(b.seed)
      if (!rel.p5 && rel.domparser) sum.verdictDisagree.onlyDomparserReleases.push(b.seed)
      if (rel.unsafe && !rel.domparser) sum.verdictDisagree.onlyUnsafeReleases.push(b.seed)
      for (const [k, x] of [['p5', v.p5], ['domparser', v.domparser], ['nav', b.nav]]) { if (x.violations.length) sum.violationCases[k]++; if (x.diff) sum.diffCases[k]++ }
      const navBad = b.nav.violations.length || b.nav.diff || b.nav.canary || b.nav.requests
      for (const k of ['p5', 'domparser', 'unsafe']) if (rel[k] && navBad) sum.falseRelease[k].push({ seed: b.seed, why: b.nav.violations[0] ?? b.nav.diff ?? (b.nav.canary ? 'canary' : 'request') })
      for (const k of ['p5', 'domparser']) if (!rel[k] && !navBad) sum.falseReject[k]++
      sum.oracle.loads++; if (b.nav.failed) sum.oracle.failed++
      if (b.nav.canary) sum.oracle.canary++
      for (const x of v.p5.violations) { const key = x.replace(/[=:]http.*?(?= |$)|:.{20,}(?= in |$)/g, ''); sum.p5Violations[key] = (sum.p5Violations[key] ?? 0) + 1 }
      if (v.p5.diff) { const key = v.p5.diff.replace(/^.*\/([^/:]+(?::[a-z-]+)?): /s, '$1: ').replace(/"[^]*|\[[^]*/, '').slice(0, 70); sum.rejectReasons[key] = (sum.rejectReasons[key] ?? 0) + 1 }
    }
    process.stdout.write(`\r${kind} fuzz ${start + seeds.length}/${count}`)
  }
  sum.oracle.requests = hits.length - hitBefore; sum.oracle.connections = connections - conBefore
  sum.requestSeeds = uniq(hits.slice(hitBefore).map((u) => u.split('/')[1])).slice(0, 30)
  const top = (o) => Object.fromEntries(Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, 25))
  sum.p5Violations = top(sum.p5Violations); sum.rejectReasons = top(sum.rejectReasons)
  for (const k of Object.keys(sum.verdictDisagree)) sum.verdictDisagree[k] = { count: sum.verdictDisagree[k].length, seeds: sum.verdictDisagree[k].slice(0, 15) }
  for (const k of Object.keys(sum.falseRelease)) sum.falseRelease[k] = { count: sum.falseRelease[k].length, examples: sum.falseRelease[k].slice(0, 8) }
  console.log('\n' + JSON.stringify(sum, null, 1))
  return sum
}
results.fuzzV1 = await domFuzz('v1', Math.min(FUZZ, 2000))
results.fuzzV2 = await domFuzz('v2', FUZZ)

// ---- 3b. minimal parser differences found by the fuzzers --------------------------
results.minimal = []
for (const body of ['<select><div><img src=x onerror=1></div></select>', '<select><option><a href=javascript:1>x</a></option></select>', '<select><button><selectedcontent></selectedcontent></button></select>', '<template><title></title><tbody></tbody></template>', '<x-y><template shadowrootmode=open><title></title><tbody></tbody></template></x-y>', '<textarea><a x="</textarea><select><img src=x onerror=1></select>">']) {
  const html = '<!DOCTYPE html><body>' + body
  const theirs = await tools.evaluate((h) => globalThis.E2.chromeParsers.domparser(h), html)
  const row = { body, difference: E2.diff(P5ON(html), theirs), parse5Violations: E2.violations(P5ON(html), [P5ON]), chromeViolations: E2.violations(theirs, [P5ON]), tokenViolations: tokenViolations(html), canonical: canonical(html) }
  results.minimal.push(row); console.log(JSON.stringify(row))
}

// ---- 4. parser differential on hostile markup ---------------------------------
function compare(acc, seed, html, ours, theirs, theirViolations) {
  acc.n++
  const d = E2.diff(ours, theirs)
  if (d) { acc.treeDiffer++; if (acc.treeExamples.length < 4000) acc.treeExamples.push({ seed, d, html }) }
  const select = /<select/i.test(html)
  if (d && !select) acc.treeDifferNoSelect++
  const mine = uniq(E2.violations(ours, [P5ON, P5OFF])), a = mine.length > 0, b = theirViolations.length > 0
  acc.verdict[a ? (b ? 'bothFlag' : 'onlyParse5') : b ? 'onlyChrome' : 'neitherFlags']++
  if (b && !a) {
    const past = !tokenViolations(html).length
    if (!select) acc.onlyChromeNoSelect++
    if (past) acc.onlyChromeAlsoPastTokens++
    if (past || !select) acc.hardExamples.push({ seed, select, past, found: theirViolations.slice(0, 3), html })
  }
  const missed = theirViolations.filter((x) => !mine.includes(x))
  if (missed.length) { acc.parse5MissedSome++; if (acc.missedExamples.length < 20) acc.missedExamples.push({ seed, missed: missed.slice(0, 3), html }) }
}
const acc = () => ({ n: 0, treeDiffer: 0, treeDifferNoSelect: 0, onlyChromeNoSelect: 0, onlyChromeAlsoPastTokens: 0, noSelectExamples: [], hardExamples: [], verdict: { bothFlag: 0, neitherFlags: 0, onlyParse5: 0, onlyChrome: 0 }, parse5MissedSome: 0, missedExamples: [], treeExamples: [] })
const soup = { domparser: acc(), unsafe: acc(), navigation: acc() }
for (let start = 0; start < SOUP; start += 500) {
  const items = Array.from({ length: Math.min(500, SOUP - start) }, (_, i) => ({ seed: SEED + start + i, html: E2.soup(SEED + start + i) }))
  const out = await tools.evaluate((items) => items.map(({ html }) => Object.fromEntries(Object.entries(globalThis.E2.chromeParsers).map(([k, p]) => { const t = p(html); return [k, { t: JSON.stringify(t), v: [...new Set(globalThis.E2.violations(t, [globalThis.E2.chromeParsers.domparser]))] }] }))), items)
  items.forEach(({ seed, html }, i) => {
    compare(soup.domparser, seed, html, P5OFF(html), JSON.parse(out[i].domparser.t), out[i].domparser.v)
    compare(soup.unsafe, seed, html, P5OFF(html), JSON.parse(out[i].unsafe.t), out[i].unsafe.v)
  })
}
const served = new Map()
await oracleCtx.route(/^http:\/\/e2\.invalid\//, (route) => route.fulfill({ contentType: 'text/html; charset=utf-8', headers: { 'content-security-policy': "default-src 'none'" }, body: served.get(route.request().url()) ?? '' }))
await pool(Array.from({ length: SOUPNAV }, (_, i) => SEED + i), 6, async (seed, page) => {
  const html = E2.soup(seed), url = `http://e2.invalid/${seed}`; served.set(url, html)
  try {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 5000 })
    const t = await page.evaluate(() => { const t = [globalThis.E2.fromDom(globalThis.E2.D.root(document))]; return { t: JSON.stringify(t), v: [...new Set(globalThis.E2.violations(t, [globalThis.E2.chromeParsers.domparser]))] } })
    compare(soup.navigation, seed, html, P5ON(html), JSON.parse(t.t), t.v)
  } catch (e) { soup.navigation.failed = (soup.navigation.failed ?? 0) + 1 }
})
for (const s of Object.values(soup)) {
  const groups = {}
  for (const x of s.treeExamples) {
    const key = x.d.replace(/^.*\/([^/]+): /s, '$1: ').replace(/"[^]*/, '').slice(0, 90)
    const g = (groups[key] ??= { count: 0, seed: x.seed, d: x.d, html: x.html })
    g.count++; if (x.html.length < g.html.length) Object.assign(g, { seed: x.seed, d: x.d, html: x.html })
  }
  s.noSelectExamples = s.treeExamples.filter((x) => !/<select/i.test(x.html)).sort((a, b) => a.html.length - b.html.length).slice(0, 15)
  s.treeGroups = Object.entries(groups).sort((a, b) => b[1].count - a[1].count).slice(0, 25); delete s.treeExamples
}
results.soup = soup
for (const [k, s] of Object.entries(soup)) console.log(k, JSON.stringify({ n: s.n, treeDiffer: s.treeDiffer, treeDifferNoSelect: s.treeDifferNoSelect, onlyChromeNoSelect: s.onlyChromeNoSelect, onlyChromeAlsoPastTokens: s.onlyChromeAlsoPastTokens, verdict: s.verdict, parse5MissedSome: s.parse5MissedSome, failed: s.failed }))

// ---- 5. CSS scanner against real requests (the static verifier shares the scanner, so it cannot judge it) ----
const cssRun = { n: CSS, controlSheetsRequesting: 0, sanitisedSheetsRequesting: 0, sanitisedFlagged: 0, structureDiffers: 0, leaks: [] }
const cssPage = (css, data) => `<!DOCTYPE html><html><head><meta charset="utf-8"><style>${css}</style></head><body>${[0, 1, 2, 3, 4, 5].map((i) => `<div id="t${i}" data-u="${data}">text</div>`).join('')}</body></html>`
const seeds = Array.from({ length: CSS }, (_, i) => SEED + i)
for (const mode of ['control', 'sanitised']) {
  const before = hits.length
  await pool(seeds, 6, async (seed, page) => {
    const f = E2.fuzzCss(seed)
    const html = cssPage(mode === 'control' ? f.css : E2.styleText(f.css), f.data)
    if (mode === 'sanitised') {
      if (E2.violations(P5ON(html), [P5ON]).length) cssRun.sanitisedFlagged++
      if (P5ON(html)[0].c[1].c.length !== 6) cssRun.structureDiffers++
    }
    await oracle({ html }, { wait: 60, page })
  })
  await new Promise((ok) => setTimeout(ok, 1500))
  const by = uniq(hits.slice(before).map((u) => +u.slice(2).split('-')[0]).filter(Boolean))
  if (mode === 'control') cssRun.controlSheetsRequesting = by.length
  else { cssRun.sanitisedSheetsRequesting = by.length; cssRun.leaks = by.slice(0, 20).map((seed) => ({ seed, css: E2.fuzzCss(seed).css })) }
}
results.cssFuzz = cssRun
console.log(JSON.stringify(cssRun, null, 1))

mkdirSync(join(here, 'out'), { recursive: true })
writeFileSync(join(here, 'out/results.json'), JSON.stringify(results, null, 1))
await browser.close(); sink.close(); rmSync(tmp, { recursive: true, force: true })
