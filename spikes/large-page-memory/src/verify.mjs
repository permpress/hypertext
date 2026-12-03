// Throwaway verification rules and five ways to run parse5 over the output.
import { Buffer } from 'node:buffer'
import { StringDecoder } from 'node:string_decoder'
import { parse } from 'parse5'
import { ParserStream } from 'parse5-parser-stream'
import { SAXParser } from 'parse5-sax-parser'

const BANNED = new Set(['script', 'object', 'embed', 'applet', 'base', 'link', 'frame', 'portal'])
const URL_ATTRS = new Set(['src', 'srcset', 'poster', 'background', 'action', 'formaction', 'data', 'href', 'xlink:href', 'ping'])

function checker(options = {}) {
  const violations = []
  const counts = { elements: 0, attrs: 0, placeholders: 0 }
  const nonce = options.nonce
  const seen = (s) => {
    if (!nonce) return
    for (let i = s.indexOf(nonce); i !== -1; i = s.indexOf(nonce, i + nonce.length)) counts.placeholders++
  }
  const fail = (what) => { if (violations.length < 20) violations.push(what) }
  const css = (s) => {
    if (/@import/i.test(s)) fail('css import')
    const re = /url\(\s*["']?/gi
    while (re.exec(s)) {
      const head = s.slice(re.lastIndex, re.lastIndex + 5)
      if (head !== 'data:' && head[0] !== '#') fail('css remote url')
    }
  }
  return {
    violations, counts, seen,
    css,
    element(tag, attrs) {
      counts.elements++
      const name = tag.toLowerCase()
      if (BANNED.has(name)) fail('element ' + name)
      for (const a of attrs) {
        counts.attrs++
        const n = (a.prefix ? a.prefix + ':' : '') + a.name.toLowerCase()
        const v = a.value
        seen(v)
        if (n.startsWith('on')) fail('handler ' + n)
        if (URL_ATTRS.has(n)) {
          const head = v.slice(0, 32).replace(/[\x00-\x20]/g, '').toLowerCase()
          if (head.startsWith('javascript:')) fail('javascript url')
          else if (!(head === '' || head.startsWith('data:') || head.startsWith('#') || ((name === 'a' || name === 'area') && n.endsWith('href')))) fail(`remote ${name} ${n}`)
        }
        if (n === 'style') css(v)
        if (n === 'http-equiv' && v.toLowerCase() === 'refresh') fail('meta refresh')
        if (n === 'srcdoc') {
          const inner = checkTree(parse(v))
          for (const x of inner.violations) fail('srcdoc: ' + x)
        }
      }
    },
  }
}

function checkTree(document, check = checker()) {
  const stack = [document]
  while (stack.length) {
    const node = stack.pop()
    if (node.tagName) {
      check.element(node.tagName, node.attrs)
      if (node.tagName === 'style') for (const c of node.childNodes) if (c.value !== undefined) check.css(c.value)
    }
    if (node.value !== undefined) check.seen(node.value)
    if (node.data !== undefined) check.seen(node.data)
    if (node.content) stack.push(node.content)
    if (node.childNodes) for (const c of node.childNodes) stack.push(c)
  }
  return check
}

async function* decoded(chunks) {
  const d = new StringDecoder('utf8')
  for await (const c of chunks) { const s = d.write(Buffer.from(c.buffer, c.byteOffset, c.byteLength)); if (s) yield s }
  const s = d.end(); if (s) yield s
}

export async function verifyTree(strings, options) {
  const parts = []
  for await (const s of strings) parts.push(s)
  const document = parse(parts.join(''))
  parts.length = 0
  return { ...checkTree(document, checker(options)), held: document }
}

export async function verifyTreeStream(strings, options) {
  const parser = new ParserStream()
  const done = new Promise((resolve, reject) => { parser.on('finish', resolve); parser.on('error', reject) })
  for await (const s of strings) if (!parser.write(s)) await new Promise((r) => parser.once('drain', r))
  parser.end()
  await done
  return { ...checkTree(parser.document, checker(options)), held: parser.document }
}

export async function verifySax(strings, options) {
  const check = checker(options)
  const sax = new SAXParser()
  let style = null
  sax.on('startTag', (t) => { check.element(t.tagName, t.attrs); if (t.tagName === 'style' && !t.selfClosing) style = '' })
  sax.on('endTag', (t) => { if (t.tagName === 'style' && style !== null) { check.css(style); style = null } })
  sax.on('text', (t) => { check.seen(t.text); if (style !== null) style += t.text })
  sax.on('comment', (t) => check.seen(t.text))
  const done = new Promise((resolve, reject) => { sax.on('finish', resolve); sax.on('error', reject) })
  for await (const s of strings) if (!sax.write(s)) await new Promise((r) => sax.once('drain', r))
  sax.end()
  await done
  if (style !== null) check.css(style)
  return check
}

// Replaces every long base64 run that follows ";base64," with a short unique
// placeholder before parsing. The caller then requires each placeholder to come
// back inside an attribute value, text or comment, and fails closed otherwise.
export function elider(nonce, threshold = 256) {
  const PREFIX = Buffer.from(';base64,')
  const isB64 = new Uint8Array(256)
  for (const c of 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=') isB64[c.charCodeAt(0)] = 1
  const state = { elided: 0, bytes: 0 }
  async function* run(chunks) {
    let carry = Buffer.alloc(0)   // a possible partial prefix
    let inRun = false
    let held = []                 // first bytes of a run, until it passes the threshold
    let length = 0
    const endRun = function* () {
      if (length < threshold) yield* held
      inRun = false; held = []; length = 0
    }
    for await (const raw of chunks) {
      const view = Buffer.from(raw.buffer, raw.byteOffset, raw.byteLength)
      const buf = carry.length ? Buffer.concat([carry, view]) : view
      carry = Buffer.alloc(0)
      let i = 0
      while (i < buf.length) {
        if (inRun) {
          let j = i
          while (j < buf.length && isB64[buf[j]]) j++
          if (j > i) {
            if (length < threshold) {
              held.push(Buffer.from(buf.subarray(i, Math.min(j, i + threshold - length))))
              if (length + (j - i) >= threshold) { held = []; state.elided++; yield Buffer.from(`${nonce}${state.elided}_`) }
            }
            length += j - i
            if (length >= threshold) state.bytes += j - i
          }
          i = j
          if (i < buf.length) yield* endRun()
        } else {
          const at = buf.indexOf(PREFIX, i)
          if (at === -1) {
            const keep = Math.max(i, buf.length - (PREFIX.length - 1))
            if (keep > i) yield buf.subarray(i, keep)
            carry = Buffer.from(buf.subarray(keep))
            i = buf.length
          } else {
            yield buf.subarray(i, at + PREFIX.length)
            i = at + PREFIX.length
            inRun = true
          }
        }
      }
    }
    if (inRun) yield* endRun()
    if (carry.length) yield carry
  }
  return { run, state }
}

async function elided(verify, chunks) {
  const nonce = 'pmr' + Math.random().toString(36).slice(2, 10) + '_'
  const e = elider(nonce)
  const result = await verify(decoded(e.run(chunks)), { nonce })
  if (result.counts.placeholders !== e.state.elided) result.violations.push(`elision mismatch ${result.counts.placeholders}/${e.state.elided}`)
  result.counts.elided = e.state.elided
  return result
}

export const MODES = {
  tree: (chunks) => verifyTree(decoded(chunks)),
  'tree-stream': (chunks) => verifyTreeStream(decoded(chunks)),
  sax: (chunks) => verifySax(decoded(chunks)),
  'elide-tree': (chunks) => elided(verifyTree, chunks),
  'elide-tree-stream': (chunks) => elided(verifyTreeStream, chunks),
  'elide-sax': (chunks) => elided(verifySax, chunks),
  // No re-parse: read the output once, as a release step would.
  none: async (chunks) => { let bytes = 0; for await (const c of chunks) bytes += c.length; return { violations: [], counts: { bytes } } },
}
