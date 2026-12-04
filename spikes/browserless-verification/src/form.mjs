// The output form "P1": the bytes a writer may produce and a checker accepts. Both import this file
// for the tables; the checker parses bytes by its own code (checker.mjs) and does not trust the writer.
//
// Grammar (terminals are exact bytes; no whitespace exists unless written):
//
//   file      = "<!DOCTYPE html><html><head>" "<meta charset=\"utf-8\">" csp [title] [style] "</head>"
//               "<body>" flow* "</body></html>"            (end of file; no newline after)
//   csp       = "<meta http-equiv=\"Content-Security-Policy\" content=\"" CSP "\">"
//   title     = "<title>" text "</title>"
//   style     = "<style>" css "</style>"
//   flow      = text | block | phrasing
//   element   = "<" name { " " attr } ">" content "</" name ">"    (void: "<" name {attr} ">")
//   attr      = aname "=\"" avalue "\""      names lowercase, in the fixed order of ATTRIBUTES
//   text      = { tchar | ref }      tchar: tab, LF, U+0020..U+007E but not < > &, U+00A0..U+D7FF,
//                                    U+E000..U+10FFFD minus noncharacters;  ref: &amp; &lt; &gt; &quot; &#13;
//   avalue    = { achar | ref }      achar: as tchar but no tab, LF or quote
//   css       = { rule };  see checker.mjs for the full CSS grammar
//
// Elements, content models and attributes are the tables below. Everything else is outside the form:
// script, noscript, style outside head, iframe, object, embed, svg, math, select, option, template,
// textarea, form, input, button, link, base, meta (other than the two above), comments, CDATA,
// processing instructions, entities other than the five refs, uppercase tags, single-quoted or bare
// attributes, event handler attributes, srcdoc, style attributes, and any byte order mark.

export const CSP =
  "default-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'"
export const CSP_META = `<meta http-equiv="Content-Security-Policy" content="${CSP}">`
export const PREFIX = `<!DOCTYPE html><html><head><meta charset="utf-8">${CSP_META}`

const set = (s) => new Set(s.split(' '))
export const VOID = set('br hr img')
const CONTAINERS = set('div section article nav header footer main aside blockquote')
export const BLOCKS = new Set([...CONTAINERS, ...set('p h1 h2 h3 h4 h5 h6 pre ul ol table hr')])
export const PHRASING = set('a span em strong b i u s code small sub sup mark abbr cite br img')
const HEADINGS = set('h1 h2 h3 h4 h5 h6')
export const ELEMENTS = new Set([...BLOCKS, ...PHRASING, ...set('li thead tbody tfoot tr td th')])

/** Which children an element takes. 'flow' = text, blocks and phrasing; 'phrasing' = text and phrasing. */
const MODEL = new Map()
for (const t of ['body', 'li', 'td', 'th', ...CONTAINERS]) MODEL.set(t, 'flow')
for (const t of [...HEADINGS, 'p', 'pre', ...PHRASING]) MODEL.set(t, 'phrasing')
for (const t of VOID) MODEL.set(t, 'void')
MODEL.set('ul', ['li'])
MODEL.set('ol', ['li'])
MODEL.set('table', ['thead', 'tbody', 'tfoot'])
for (const t of ['thead', 'tbody', 'tfoot']) MODEL.set(t, ['tr'])
MODEL.set('tr', ['td', 'th'])

export const takesText = (parent) => ['flow', 'phrasing'].includes(MODEL.get(parent))

/** May `child` be a child of `parent`, given the open elements (`ancestors`, outermost first)? */
// Chrome stops nesting at 512 open elements and flattens the rest; stay well under.
export const MAX_DEPTH = 200

export function allowsChild(parent, child, ancestors) {
  if (ancestors.length >= MAX_DEPTH) return false
  const model = MODEL.get(parent)
  if (Array.isArray(model)) return model.includes(child)
  if (model === 'void' || model === undefined) return false
  if (child === 'li' || child === 'thead' || child === 'tbody' || child === 'tfoot' || child === 'tr' || child === 'td' || child === 'th') return false
  if (child === 'a' && ancestors.includes('a')) return false
  if (model === 'phrasing') return PHRASING.has(child)
  return BLOCKS.has(child) || PHRASING.has(child)
}

const GLOBAL = ['id', 'class', 'lang', 'dir', 'title']
/** The attributes of each element, in the only order in which they may be written. */
export const ATTRIBUTES = (tag) => {
  if (tag === 'a') return [...GLOBAL, 'href']
  if (tag === 'img') return [...GLOBAL, 'src', 'alt', 'width', 'height']
  if (tag === 'td' || tag === 'th') return [...GLOBAL, 'colspan', 'rowspan']
  if (tag === 'ol') return [...GLOBAL, 'start']
  return GLOBAL
}

// A noncharacter is U+FDD0..U+FDEF or any code point ending in FFFE or FFFF.
const ASTRAL = Array.from({ length: 16 }, (_, plane) => `\\u{${(plane + 1).toString(16)}0000}-\\u{${(plane + 1).toString(16)}FFFD}`).join('')
const COMMON = `\\x20-\\x25\\x27-\\x3b\\x3d\\x3f-\\x7e\\u00a0-\\ud7ff\\ue000-\\ufdcf\\ufdf0-\\ufffd${ASTRAL}`
const REFS = '&(?:amp|lt|gt|quot|#13);'
const TEXT_CLASS = `[\\t\\n${COMMON}]`
export const TEXT = new RegExp(`^${TEXT_CLASS}*(?:${REFS}${TEXT_CLASS}*)*$`, 'u')
const ATTR_CLASS = `[${COMMON.replace('\\x20-\\x25', '\\x20-\\x21\\x23-\\x25')}]`
export const ATTR_VALUE_RAW = new RegExp(`^${ATTR_CLASS}*(?:${REFS}${ATTR_CLASS}*)*$`, 'u')

const REF_VALUE = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#13;': '\r' }
export const decodeRefs = (s) => s.replace(/&(?:amp|lt|gt|quot|#13);/g, (m) => REF_VALUE[m])

export const IDENT = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/
export const ATTR_CHECKS = {
  id: (v) => IDENT.test(v),
  class: (v) => /^[A-Za-z][A-Za-z0-9_-]{0,63}(?: [A-Za-z][A-Za-z0-9_-]{0,63}){0,15}$/.test(v),
  lang: (v) => /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{1,8}){0,3}$/.test(v),
  dir: (v) => v === 'ltr' || v === 'rtl' || v === 'auto',
  title: () => true,
  alt: () => true,
  href: (v) => /^#[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(v) || /^https?:\/\/[A-Za-z0-9._~:/?#\[\]@!$&'()*+,;=%-]{1,2000}$/.test(v),
  width: (v) => /^[1-9][0-9]{0,4}$/.test(v),
  height: (v) => /^[1-9][0-9]{0,4}$/.test(v),
  colspan: (v) => /^[1-9][0-9]{0,2}$/.test(v),
  rowspan: (v) => /^[1-9][0-9]{0,2}$/.test(v),
  start: (v) => /^-?[0-9]{1,5}$/.test(v),
}

export const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp']
export const FONT_TYPES = ['font/woff2']
/** What the first bytes of a resource must look like for its declared type; not a safety measure. */
export const MAGIC = {
  'image/png': (b) => b.length > 8 && b.readUInt32BE(0) === 0x89504e47,
  'image/jpeg': (b) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  'image/gif': (b) => b.length > 6 && b.toString('latin1', 0, 4) === 'GIF8',
  'image/webp': (b) => b.length > 12 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP',
  'font/woff2': (b) => b.length > 4 && b.toString('latin1', 0, 4) === 'wOF2',
}

export const PLACEHOLDER_NONCE = /^[0-9a-f]{32}$/
export const placeholder = (nonce, index) => `PM-${nonce}-${index}`

// CSS pieces, shared by the writer and the checker.
export const CSS_PROPERTIES = set(
  'color background-color background-image font-family font-size font-weight font-style line-height text-align text-decoration text-indent letter-spacing ' +
    'margin margin-top margin-right margin-bottom margin-left padding padding-top padding-right padding-bottom padding-left ' +
    'border border-top border-right border-bottom border-left border-width border-style border-color border-radius ' +
    'width max-width min-width height max-height min-height display white-space list-style-type vertical-align float clear overflow word-break text-transform opacity',
)
export const CSS_PSEUDO = set('hover first-child last-child link visited')
export const CSS_TYPES = new Set([...ELEMENTS, 'html', 'body'])
