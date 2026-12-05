// Turns what the in-page reader captured into the five candidate files, and scores them.
import { declarationsOf } from '../../../packages/harness/src/css.ts'
import { decodePng } from '../../../packages/harness/src/png.ts'

export const CANDIDATES = ['S', 'SB', 'R', 'RB', 'H', 'C']
export const LABELS = { S: 'served text as is', SB: 'served text, url() resolved against the sheet', R: 'CSSOM cssText as read', RB: 'CSSOM cssText, url() resolved against the sheet', H: 'served text while it matches the live rules, else CSSOM', C: 'computed styles on each element' }

const IMPORT_STATEMENT = /@import\s+(?:url\([^)]*\)|"[^"]*"|'[^']*')[^;]*;/gi
const stripImports = (t) => t.replace(IMPORT_STATEMENT, '')
const URL_FUNCTION = /url\(\s*(["']?)(.*?)\1\s*\)/gi
function resolveUrls(text, base) {
  return text.replace(URL_FUNCTION, (whole, q, address) => {
    if (/^(data:|#)/i.test(address.trim())) return whole
    try { return `url("${new URL(address.trim(), base).href}")` } catch { return whole }
  })
}

/** The text a candidate reads for one sheet, or undefined and why not. */
export function textOf(rec, cand) {
  if (rec.loadFailed) return { lost: 'import failed to load' }
  const served = rec.served === undefined ? undefined : stripImports(rec.served)
  const resolved = served === undefined ? undefined : resolveUrls(served, rec.base)
  const cssom = rec.cssom
  const need = (v, why) => (v === undefined ? { lost: why } : { text: v })
  if (cand === 'S') return need(served, rec.servedError ?? 'no served text')
  if (cand === 'SB') return need(resolved, rec.servedError ?? 'no served text')
  if (cand === 'R') return need(cssom, rec.cssomError ?? 'no cssom')
  const cssomResolved = cssom === undefined ? undefined : resolveUrls(cssom, rec.base)
  if (cand === 'RB') return need(cssomResolved, rec.cssomError ?? 'no cssom')
  if (cand === 'H') {
    if (rec.match) return { text: resolved, via: 'served' }
    if (cssomResolved !== undefined) return { text: cssomResolved, via: 'cssom' }
    return resolved === undefined ? { lost: `${rec.cssomError ?? ''} ${rec.servedError ?? ''}`.trim() } : { text: resolved, via: 'served-unchecked' }
  }
}

function wrap(rec, text) {
  let t = text
  // WebKit leaves the imported sheet's own media empty; the import rule holds the list.
  const media = rec.kind === 'import' ? rec.importMedia || rec.media : rec.media
  if (media && media !== 'all') t = `@media ${media}{${t}}`
  if (rec.kind === 'import') {
    if (rec.supports) t = `@supports ${rec.supports.startsWith('(') ? rec.supports : `(${rec.supports})`}{${t}}`
    if (rec.layer !== undefined && rec.layer !== null && rec.layer !== 'unsupported') t = rec.layer === '' ? `@layer{${t}}` : `@layer ${rec.layer}{${t}}`
  }
  return t
}

const escapeOnce = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;')

/** The candidate's file and what it lost. */
export function buildFile(capture, computedSkeleton, cand) {
  if (cand === 'C') return { html: computedSkeleton, lost: [] }
  const lost = []
  const byRoot = new Map()
  for (const rec of capture.sheets) {
    if (rec.disabled || rec.alternate) continue
    const r = textOf(rec, cand)
    if (r.lost !== undefined) { lost.push({ href: rec.href, kind: rec.kind, why: r.lost }); continue }
    const list = byRoot.get(rec.root) ?? []
    list.push(wrap(rec, r.text))
    byRoot.set(rec.root, list)
  }
  let html = capture.skeleton
  for (const { id, depth } of capture.roots) {
    const style = `<style>${(byRoot.get(id) ?? []).join('\n')}</style>`
    let s = style
    for (let i = 0; i < depth; i++) s = escapeOnce(s)
    html = html.replace(`@@PM:${id}@@`, () => s)
  }
  return { html, lost }
}

/** Declarations of every sheet's text, as the candidate reads it. */
export function declarationsFor(capture, cand) {
  const out = []
  for (const rec of capture.sheets) {
    const r = textOf(rec, cand)
    if (r.text !== undefined) out.push(...declarationsOf(r.text))
  }
  return out
}

const count = (list) => { const m = new Map(); for (const k of list) m.set(k, (m.get(k) ?? 0) + 1); return m }
/** Recall and precision of a candidate's declarations against the truth, as multisets. */
export function compareDeclarations(truth, cand) {
  const t = count(truth), c = count(cand)
  let hit = 0
  for (const [k, n] of t) hit += Math.min(n, c.get(k) ?? 0)
  const missing = [], extra = []
  for (const [k, n] of t) if ((c.get(k) ?? 0) < n) missing.push(k)
  for (const [k, n] of c) if ((t.get(k) ?? 0) < n) extra.push(k)
  return { truth: truth.length, cand: cand.length, hit, missing, extra }
}

/** How many pixels differ between two screenshots, and the first differing region. */
export function pixelDiff(pngA, pngB) {
  const a = decodePng(pngA), b = decodePng(pngB)
  if (a.width !== b.width || a.height !== b.height) return { differing: -1, size: `${a.width}x${a.height} vs ${b.width}x${b.height}` }
  let differing = 0
  for (let i = 0; i < a.rgba.length; i += 4) {
    if (a.rgba[i] !== b.rgba[i] || a.rgba[i + 1] !== b.rgba[i + 1] || a.rgba[i + 2] !== b.rgba[i + 2]) differing++
  }
  return { differing, total: a.width * a.height }
}

/** The texts a candidate reads, one per sheet, without the wrappers. */
export function textsFor(capture, cand) {
  const out = []
  for (const rec of capture.sheets) {
    const r = textOf(rec, cand)
    if (r.text !== undefined) out.push(r.text)
  }
  return out
}

/** Runs in the page: each text goes through the engine's own parser and serializer. */
export const NORMALIZE = `((lists) => { const out = {}; for (const k of Object.keys(lists)) out[k] = lists[k].map((t) => { const s = new CSSStyleSheet(); s.replaceSync(t); return [...s.cssRules].map((r) => r.cssText).join('\\n') }); return out })`
