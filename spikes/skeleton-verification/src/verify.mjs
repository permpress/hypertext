// The verifier of B9d: Chrome's DOMParser reads the bytes, core-style code judges the tree.
// parseTree is self-contained so that parseTree.toString() runs in the page.
import { withIsolatedChrome } from '../../../packages/harness/src/chrome.ts'
import { startSinkhole } from '../../../packages/harness/src/sinkhole.ts'
import { ALLOWED_MEDIA_TYPES, cleanScheme } from './serialize.mjs'

export function parseTree(html, depthLimit = 8) {
  const NAMESPACES = {
    'http://www.w3.org/1999/xhtml': 'html',
    'http://www.w3.org/2000/svg': 'svg',
    'http://www.w3.org/1998/Math/MathML': 'math',
  }
  const doc = typeof html === 'string' ? new DOMParser().parseFromString(html, 'text/html') : html
  const children = (nodes) => {
    const out = []
    for (const node of nodes) {
      if (node.nodeType === 3) {
        if (typeof out[out.length - 1] === 'string') out[out.length - 1] += node.data
        else out.push(node.data)
      } else if (node.nodeType === 8) out.push({ comment: node.data })
      else if (node.nodeType === 1) out.push(element(node))
      else out.push({ comment: `node type ${node.nodeType}` })
    }
    return out
  }
  const element = (el) => {
    const namespace = NAMESPACES[el.namespaceURI]
    if (!namespace) throw new Error(`namespace ${el.namespaceURI}`)
    const tree = {
      namespace,
      name: el.localName,
      attributes: [...el.attributes].map((a) => [a.name, a.value]),
      children: children(el.childNodes),
    }
    if (namespace === 'html' && el.localName === 'template') tree.content = children(el.content.childNodes)
    if (namespace === 'html' && el.localName === 'iframe' && el.hasAttribute('srcdoc') && depthLimit > 0)
      tree.srcdoc = parseTree(el.getAttribute('srcdoc'), depthLimit - 1)
    return tree
  }
  const extra = []
  for (const node of doc.childNodes) {
    if (node.nodeType === 10 || node === doc.documentElement) continue
    extra.push(...children([node]))
  }
  return {
    doctypeName: doc.doctype ? doc.doctype.name : null,
    compatMode: doc.compatMode === 'CSS1Compat' ? 'standards' : 'quirks',
    extra,
    root: element(doc.documentElement),
  }
}
// parseTree calls itself by name, so the page needs it under that name.
export const PARSE_TREE_SOURCE = parseTree.toString()

const LOADING = new Set(['src', 'srcset', 'imagesrcset', 'poster', 'data', 'action', 'formaction', 'ping', 'background', 'attributionsrc'])

/** B9d's violation scan on the parsed tree. */
const STRICT_SLOTS = new Set(['img src', 'video src', 'video poster', 'audio src', 'source src'])
const STRICT_DATA = /^data:([a-z]+\/[a-z0-9.+-]+);base64,[A-Za-z0-9+/=]*$/
/** Proposed stricter rule: a loading address is a fragment or base64 data of an allowed type, on an allowed element and attribute. */
function* strictViolations(el, here) {
  for (const [n, v] of el.attributes) {
    if (!LOADING.has(n)) continue
    if (v.startsWith('#') || v.startsWith('about:srcdoc#')) continue
    const m = STRICT_DATA.exec(v)
    if (!(m && ALLOWED_MEDIA_TYPES.has(m[1]) && STRICT_SLOTS.has(`${el.name} ${n}`))) yield [here, `strict: ${el.name} ${n}=${v.slice(0, 30)}`]
  }
  if (el.name === 'iframe' && !el.attributes.some(([n, v]) => n === 'sandbox' && v === '')) yield [here, 'strict: iframe without sandbox=""']
  if (['object', 'embed', 'applet', 'frame', 'frameset'].includes(el.name)) yield [here, `strict: element ${el.name}`]
}

function* violations(el, path, strict, allowStyle) {
  const here = `${path}/${el.name}`
  if (strict) yield* strictViolations(el, here)
  for (const [n, v] of el.attributes) {
    if (/^on/i.test(n)) yield [here, `attribute ${n}`]
    if (LOADING.has(n) && !(/^data:/i.test(v.trimStart()) || v.startsWith('#') || v.startsWith('about:srcdoc#')))
      yield [here, `loading attribute ${n}`]
    if (n === 'href') {
      const scheme = cleanScheme(v)
      if (!(v.startsWith('#') || v.startsWith('about:srcdoc#') || (scheme && ['http', 'https', 'mailto', 'tel'].includes(scheme))))
        yield [here, `href ${v.slice(0, 20)}`]
    }
    if (n.startsWith('shadowroot') && !(el.name === 'template' && n === 'shadowrootmode' && v === 'open'))
      yield [here, `attribute ${n}`]
  }
  if (el.namespace === 'html' && ['script', 'link', 'base', ...(allowStyle ? [] : ['style'])].includes(el.name)) yield [here, `element ${el.name}`]
  if (el.name === 'meta' && el.attributes.some(([n, v]) => n === 'http-equiv' && v.toLowerCase() === 'refresh')) yield [here, 'refresh']
  let index = 0
  for (const kid of [...el.children, ...(el.content ?? [])]) {
    index++
    if (typeof kid === 'object' && 'name' in kid) yield* violations(kid, `${here}[${index}]`, strict, allowStyle)
  }
  if (el.srcdoc) yield* violations(el.srcdoc.root, `${here}[srcdoc]`, strict, allowStyle)
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

function firstDifference(a, b, path) {
  if (typeof a === 'string' || typeof b === 'string') return a === b ? undefined : [path, 'text']
  if ('comment' in a || 'comment' in b) return same(a, b) ? undefined : [path, 'comment']
  if (a.namespace !== b.namespace || a.name !== b.name) return [path, `name ${a.name} / ${b.name}`]
  const here = `${path}/${a.name}`
  if (!same(a.attributes, b.attributes)) return [here, 'attributes']
  if (Boolean(a.content) !== Boolean(b.content)) return [here, 'content on one side']
  if (Boolean(a.srcdoc) !== Boolean(b.srcdoc)) return [here, 'srcdoc on one side']
  const pairs = (x, y, label) => {
    if (x.length !== y.length) return [`${here}${label}`, `child count ${x.length} / ${y.length}`]
    for (let i = 0; i < x.length; i++) {
      const d = firstDifference(x[i], y[i], `${here}${label}[${i}]`)
      if (d) return d
    }
  }
  return pairs(a.children, b.children, '') ?? (a.content && pairs(a.content, b.content, '#content')) ?? (a.srcdoc && matchDocument(a.srcdoc, b.srcdoc, `${here}#srcdoc`))
}
function matchDocument(intended, parsed, path) {
  if (intended.doctypeName !== parsed.doctypeName || parsed.doctypeName !== 'html') return [path, 'doctype']
  if (intended.compatMode !== parsed.compatMode || parsed.compatMode !== 'standards') return [path, 'compatMode']
  if (intended.extra.length || parsed.extra.length) return [path, 'extra']
  return firstDifference(intended.root, parsed.root, path)
}
function hasClosedShadow(el) {
  if (el.name === 'template' && el.attributes.some(([n, v]) => n === 'shadowrootmode' && v.toLowerCase() !== 'open')) return true
  return [...el.children, ...(el.content ?? [])].some((k) => typeof k === 'object' && 'name' in k && hasClosedShadow(k)) || (el.srcdoc ? hasClosedShadow(el.srcdoc.root) : false)
}
function hasUnparsedSrcdoc(el) {
  if (el.name === 'iframe' && el.attributes.some(([n]) => n === 'srcdoc') && !el.srcdoc) return true
  return [...el.children, ...(el.content ?? [])].some((k) => typeof k === 'object' && 'name' in k && hasUnparsedSrcdoc(k)) || (el.srcdoc ? hasUnparsedSrcdoc(el.srcdoc.root) : false)
}

export function matchTrees(intended, parsed, { strict = false, allowStyle = false } = {}) {
  if (hasClosedShadow(parsed.root)) return { ok: false, reason: 'closed-shadow-root', path: '', detail: '' }
  for (const [path, detail] of violations(parsed.root, '', strict, allowStyle)) return { ok: false, reason: 'violation', path, detail }
  if (hasUnparsedSrcdoc(parsed.root)) return { ok: false, reason: 'depth', path: '', detail: '' }
  const d = matchDocument(intended, parsed, '')
  return d ? { ok: false, reason: 'mismatch', path: d[0], detail: d[1] } : { ok: true }
}

const depthOf = (tree) => {
  const walk = (el) => {
    let deepest = 0
    for (const k of [...el.children, ...(el.content ?? [])]) if (typeof k === 'object' && 'name' in k) deepest = Math.max(deepest, walk(k))
    return el.srcdoc ? Math.max(deepest, 1 + depthOf(el.srcdoc)) : deepest
  }
  return walk(tree.root)
}

/** Runs `use(verifyBytes, chrome)` with one sealed Chrome behind a sinkhole. */
export async function withChromeVerifier(use, { localOrigins = [], timeLimitMs = 3_600_000 } = {}) {
  const sinkhole = await startSinkhole(localOrigins)
  try {
    return await withIsolatedChrome({ proxyPort: sinkhole.port, timeLimitMs }, async (devTools) => {
      const { targetId } = await devTools.send('Target.createTarget', { url: 'about:blank' })
      const { sessionId } = await devTools.send('Target.attachToTarget', { targetId, flatten: true })
      await devTools.send('Page.enable', {}, sessionId)
      await devTools.send('Runtime.enable', {}, sessionId)
      const evaluate = async (expression, options = {}) => {
        const answer = await devTools.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, ...options }, sessionId)
        if (answer.exceptionDetails) throw new Error(`page: ${answer.exceptionDetails.exception?.description ?? answer.exceptionDetails.text}`)
        return answer.result.value
      }
      await evaluate(`globalThis.parseTree = ${PARSE_TREE_SOURCE}`)
      const verifyBytes = async (bytes, intended, { strict = false, allowStyle = false } = {}) => {
        let text
        try {
          text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
        } catch {
          return { ok: false, reason: 'encoding', path: '', detail: '' }
        }
        let json
        try {
          json = await evaluate(`JSON.stringify(parseTree(${JSON.stringify(text)}, ${depthOf(intended)}))`)
        } catch (error) {
          return { ok: false, reason: 'mismatch', path: '', detail: `parse failed: ${error.message.slice(0, 80)}` }
        }
        return matchTrees(intended, JSON.parse(json), { strict, allowStyle })
      }
      return use(verifyBytes, { devTools, sessionId, evaluate, sinkhole })
    })
  } finally {
    await sinkhole.close()
  }
}
