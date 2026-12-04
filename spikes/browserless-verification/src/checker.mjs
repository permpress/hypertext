// The checker: accepts a file only if it parses, by this file's own code, as the form in form.mjs, and
// every placeholder is where the manifest says. Nothing else is accepted: there is no repair and no
// "ignore what is unknown". It reads the skeleton, the file before any encoded bytes are inserted.
import {
  allowsChild,
  ATTR_CHECKS,
  ATTR_VALUE_RAW,
  ATTRIBUTES,
  CSP,
  CSS_PROPERTIES,
  CSS_PSEUDO,
  CSS_TYPES,
  decodeRefs,
  ELEMENTS,
  FONT_TYPES,
  IMAGE_TYPES,
  PLACEHOLDER_NONCE,
  placeholder,
  PREFIX,
  TEXT,
  takesText,
  VOID,
} from './form.mjs'

export class Rejected extends Error {}
const reject = (reason, at) => {
  throw new Rejected(`${reason} (at ${at})`)
}

const UTF8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
const OPEN = /<([a-z][a-z0-9]*)/y
const CLOSE = /<\/([a-z][a-z0-9]*)>/y
const ATTRIBUTE = /([a-z]+)="([^"]*)"/y

class Slots {
  constructor(manifest) {
    this.manifest = manifest
    this.seen = []
  }
  /** Reads `data:<mime>;base64,<placeholder>` from `text`; throws unless it is the next slot. */
  take(text, allowedTypes, at) {
    const found = /^data:([a-z0-9/]+);base64,(PM-[0-9a-f]{32}-([0-9]+))$/.exec(text)
    if (!found) return reject('a data address that is not a placeholder', at)
    const [, mime, token, index] = found
    const want = this.manifest.slots[this.seen.length]
    if (!want) return reject('more placeholders than the manifest lists', at)
    if (!allowedTypes.includes(mime)) return reject(`type ${mime} not allowed here`, at)
    if (token !== placeholder(this.manifest.nonce, this.seen.length) || Number(index) !== this.seen.length)
      return reject('a placeholder that is not the next one', at)
    if (want.mime !== mime) return reject('a placeholder whose type differs from the manifest', at)
    this.seen.push({ index: this.seen.length, mime })
  }
}

// ---- CSS ----------------------------------------------------------------------------------------
const STRING_TERM = /"[A-Za-z0-9 _-]{0,40}"/y
const NUMBER = /-?(?:[0-9]+|[0-9]*\.[0-9]+)(?:px|em|rem|%|pt|vh|vw|ex|ch)?/y
const HEX = /#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})(?![0-9a-zA-Z])/y
const WORD = /[a-z][a-z-]*(?![a-zA-Z0-9(_-])/y
const COLOR_FN = /(?:rgba?|hsla?)\((?:-?[0-9.]+%?[ ,]){2,3}-?[0-9.]+%?\)/y
const URL_TERM = /url\((data:[a-z0-9/]+;base64,PM-[0-9a-f]{32}-[0-9]+)\)/y
const SELECTOR_PART = /(?:[a-z][a-z0-9]*|\*)?(?:\.[A-Za-z][A-Za-z0-9_-]*|#[A-Za-z][A-Za-z0-9_-]*|:[a-z-]+)*/y

function sticky(re, s, i) {
  re.lastIndex = i
  const m = re.exec(s)
  return m ? m[0] : null
}

function checkCss(css, slots, offset) {
  let i = 0
  const at = () => offset + i
  const fail = (why) => reject(`css: ${why}`, at())
  while (i < css.length) {
    if (css.startsWith('@font-face{', i)) {
      const m = /^@font-face\{font-family:"[A-Za-z0-9 _-]{1,40}";src:url\((data:font\/woff2;base64,PM-[0-9a-f]{32}-[0-9]+)\)\}/.exec(css.slice(i, i + 300))
      if (!m) fail('malformed @font-face')
      slots.take(m[1], FONT_TYPES, at())
      i += m[0].length
      continue
    }
    // selectors
    for (;;) {
      const part = sticky(SELECTOR_PART, css, i)
      if (!part) fail('selector expected')
      const compound = /^(?<type>[a-z][a-z0-9]*|\*)?(?<rest>.*)$/.exec(part)
      if (compound.groups.type && compound.groups.type !== '*' && !CSS_TYPES.has(compound.groups.type)) fail('unknown type selector')
      for (const pseudo of compound.groups.rest.matchAll(/:([a-z-]+)/g)) if (!CSS_PSEUDO.has(pseudo[1])) fail('pseudo-class not allowed')
      i += part.length
      const next = css[i]
      if (next === ' ' || next === '>') {
        i += 1
        continue
      }
      if (next === ',') {
        i += 1
        continue
      }
      break
    }
    if (css[i] !== '{') fail('"{" expected')
    i += 1
    for (;;) {
      const prop = sticky(/[a-z-]+/y, css, i)
      if (!prop || !CSS_PROPERTIES.has(prop)) fail('property not allowed')
      i += prop.length
      if (css[i] !== ':') fail('":" expected')
      i += 1
      let terms = 0
      for (;;) {
        let term = sticky(COLOR_FN, css, i) ?? sticky(HEX, css, i) ?? sticky(NUMBER, css, i) ?? sticky(WORD, css, i) ?? sticky(STRING_TERM, css, i)
        if (term === null) {
          const url = sticky(URL_TERM, css, i)
          if (url === null) fail('value expected')
          if (prop !== 'background-image') fail('url() outside background-image')
          slots.take(url.slice(4, -1), IMAGE_TYPES, at())
          term = url
        }
        // string terms are only for font-family
        if (term.startsWith('"') && prop !== 'font-family') fail('string outside font-family')
        i += term.length
        terms += 1
        if (css[i] === ' ' || css[i] === ',') {
          i += 1
          continue
        }
        break
      }
      if (css[i] === ';') {
        i += 1
        continue
      }
      if (css[i] === '}') {
        i += 1
        break
      }
      fail('";" or "}" expected')
    }
  }
}

// ---- The document -------------------------------------------------------------------------------
/**
 * @param {Buffer} bytes the skeleton
 * @param {{nonce: string, slots: {mime: string}[]}} manifest
 * @returns {{ok: true, tree?: object, slots: object[]} | {ok: false, reason: string}}
 */
export function checkSkeleton(bytes, manifest, { wantTree = false } = {}) {
  try {
    return { ok: true, ...parse(bytes, manifest, wantTree) }
  } catch (error) {
    if (error instanceof Rejected) return { ok: false, reason: error.message }
    throw error
  }
}

function parse(bytes, manifest, wantTree) {
  if (!PLACEHOLDER_NONCE.test(manifest.nonce)) reject('manifest nonce is not 32 hex digits', 0)
  let s
  try {
    s = UTF8.decode(bytes)
  } catch {
    return reject('not valid UTF-8', 0)
  }
  if (!s.startsWith(PREFIX)) reject('does not start with the doctype, charset and policy', 0)
  const slots = new Slots(manifest)
  const root = { n: 'html', a: [], c: [{ n: 'head', a: [], c: [{ n: 'meta', a: [['charset', 'utf-8']], c: [] }, { n: 'meta', a: [['http-equiv', 'Content-Security-Policy'], ['content', CSP]], c: [] }] }] }
  const head = root.c[0]
  let i = PREFIX.length

  if (s.startsWith('<title>', i)) {
    const end = s.indexOf('</title>', i)
    if (end < 0) reject('unterminated title', i)
    const text = s.slice(i + 7, end)
    if (!TEXT.test(text)) reject('title has a character or reference outside the form', i)
    head.c.push({ n: 'title', a: [], c: text === '' ? [] : [decodeRefs(text)] })
    i = end + 8
  }
  if (s.startsWith('<style>', i)) {
    const end = s.indexOf('</style>', i)
    if (end < 0) reject('unterminated style', i)
    const css = s.slice(i + 7, end)
    checkCss(css, slots, i + 7)
    head.c.push({ n: 'style', a: [], c: css === '' ? [] : [css] })
    i = end + 8
  }
  if (!s.startsWith('</head><body>', i)) reject('head must end here', i)
  i += 13

  const body = { n: 'body', a: [], c: [], k: 0 }
  root.c.push(body)
  const stack = [body]
  const names = ['body']
  for (;;) {
    const top = stack[stack.length - 1]
    if (s.charCodeAt(i) !== 0x3c) {
      let end = s.indexOf('<', i)
      if (end < 0) reject('file ends inside an element', i)
      let text = s.slice(i, end)
      if (!TEXT.test(text)) reject('text has a character or reference outside the form', i)
      if (!takesText(top.n)) reject(`text not allowed in ${top.n}`, i)
      text = decodeRefs(text)
      // The parser drops a line feed that directly follows the start tag of pre.
      if (top.n === 'pre' && top.k === 0 && text.startsWith('\n')) text = text.slice(1)
      if (text !== '') {
        top.k += 1
        if (wantTree) top.c.push(text)
      }
      i = end
      continue
    }
    if (s.charCodeAt(i + 1) === 0x2f) {
      CLOSE.lastIndex = i
      const m = CLOSE.exec(s)
      if (!m || m.index !== i) reject('malformed end tag', i)
      if (m[1] !== names[names.length - 1]) reject(`end tag ${m[1]} does not match open ${names[names.length - 1]}`, i)
      i += m[0].length
      if (names.length === 1) {
        if (s.slice(i) !== '</html>') reject('the file must end with </html>', i)
        break
      }
      stack.pop()
      names.pop()
      continue
    }
    OPEN.lastIndex = i
    const m = OPEN.exec(s)
    if (!m || m.index !== i) reject('malformed start tag', i)
    const tag = m[1]
    if (!ELEMENTS.has(tag)) reject(`element ${tag} is outside the form`, i)
    if (!allowsChild(top.n, tag, names)) reject(`${tag} not allowed in ${top.n}`, i)
    i += m[0].length
    const attrs = []
    const order = ATTRIBUTES(tag)
    let last = -1
    while (s.charCodeAt(i) === 0x20) {
      i += 1
      ATTRIBUTE.lastIndex = i
      const a = ATTRIBUTE.exec(s)
      if (!a || a.index !== i) reject('malformed attribute', i)
      const [whole, name, raw] = a
      const position = order.indexOf(name)
      if (position < 0) reject(`attribute ${name} not allowed on ${tag}`, i)
      if (position <= last) reject(`attribute ${name} repeated or out of order`, i)
      last = position
      if (!ATTR_VALUE_RAW.test(raw)) reject('attribute value has a character outside the form', i)
      const value = decodeRefs(raw)
      if (name === 'src') slots.take(value, IMAGE_TYPES, i)
      else if (!ATTR_CHECKS[name](value)) reject(`value of ${name} not allowed`, i)
      attrs.push([name, value])
      i += whole.length
    }
    if (s.charCodeAt(i) !== 0x3e) reject('">" expected', i)
    i += 1
    if (tag === 'img' && !attrs.some(([n]) => n === 'src') ) reject('img without src', i)
    if (tag === 'img' && !attrs.some(([n]) => n === 'alt')) reject('img without alt', i)
    const node = { n: tag, a: attrs, c: [], k: 0 }
    top.k += 1
    if (wantTree) top.c.push(node)
    if (!VOID.has(tag)) {
      stack.push(node)
      names.push(tag)
    }
  }

  // Every placeholder in the bytes is one of the manifest's, once, where the grammar put it.
  const token = `PM-${manifest.nonce}-`
  let count = 0
  for (let at = s.indexOf(token); at >= 0; at = s.indexOf(token, at + 1)) count += 1
  if (count !== slots.seen.length) reject(`${count} placeholders in the bytes, ${slots.seen.length} in their places`, 0)
  if (slots.seen.length !== manifest.slots.length) reject('manifest lists a placeholder that is not in the file', 0)
  return { slots: slots.seen, tree: wantTree ? root : undefined }
}
