// A static scan of a saved file. It accepts only a narrow, plainly written form of HTML, so its own
// small tokenizer and a browser agree on where every tag is. A tree parser is not used: browsers keep
// elements that tree parsers drop. Anything outside the form is a finding.

import { DEFAULT_FRAME_DEPTH } from '@packmein/core'

export type FindingKind = 'unreadable' | 'markup' | 'closed-root' | 'script' | 'load' | 'secret'

export interface Finding {
  kind: FindingKind
  where: string
  detail: string
}

/** A text to search for secrets, and where it was read. */
export interface Reading {
  where: string
  text: string
}

interface Scan {
  findings: Finding[]
  /** Every decoded reading of the file, for the secret search. */
  readings: Reading[]
}

/** What one HTML or SVG document, framed or not, has shown so far. */
interface DocumentState {
  framed: boolean
  inHead: boolean
  declaresCharset: boolean
  lookupsOff: boolean
  linksToWeb: boolean
}

interface Context {
  scan: Scan
  where: string
  depth: number
  document: DocumentState
}

interface Tag {
  source: string
  end: boolean
  name: string
  attributes: [string, string][]
}

// The packer writes frames down to `DEFAULT_FRAME_DEPTH`, and a `data:` address in the deepest one is
// scanned one level lower, so the scan accepts every file the packer releases. It bounds the scan's own
// work and is not a safety rule: a ninth frame with no `data:` address passes, and the tenth is flagged.
const MAX_DEPTH = DEFAULT_FRAME_DEPTH + 1
// A browser looks for the declared encoding in this many bytes at the start of a file.
const ENCODING_PRESCAN_BYTES = 1024
// Each decoding shortens the text, so the bound only limits the time a hostile file can take.
const MAX_DECODINGS = 32
// Only the named references a serializer needs; a browser knows many more spellings.
const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' }
// "&amp;" or "&#x41;" fills the group. "&copy;", or "&amp" without ";", matches with an empty group.
const REFERENCE = new RegExp(
  `&(?=[#A-Za-z0-9])(?:(${Object.keys(NAMED).join('|')}|#\\d{1,7}|#x[\\dA-Fa-f]{1,6});|#?[A-Za-z0-9]*;?)`,
  'g',
)
// Elements that leave a browser in the head of a document.
const IN_HEAD = new Set(['html', 'head', 'meta', 'title', 'style', 'link', 'base'])
// End tags after which a browser has left the head; it ignores other stray end tags there.
const ENDS_HEAD = new Set(['head', 'body', 'html', 'br'])
// Anything but the spaces HTML allows between the elements of a head. A no-break space is text.
const NOT_HTML_SPACE = /[^\t\n\f\r ]/
const CONTROL = /(?![\t\n\r])\p{Cc}/u
// The declared encoding must come first, so that no browser guesses another one. Matches
// '<!doctype html><html lang="en"><head><meta charset="utf-8">'.
const PROLOGUE =
  /^<!doctype html>[\t\n\r ]*<html(?:[\t\n\r ]+[^\t\n\r "'<>/=]+(?:="[^"<>]*")?)*[\t\n\r ]*>[\t\n\r ]*<head>[\t\n\r ]*<meta charset="utf-8">/i
// The start of a tag: "<p" or "</p".
const OPEN = /<(\/?)([A-Za-z][^\t\n\f\r />]*)/y
// What may stand between attributes: spaces and "/".
const BETWEEN = /[\t\n\f\r /]*/y
// One attribute as a browser reads it: "hidden", 'a="1"', "a='1'" or "a = 1".
const ATTRIBUTE =
  /([^\t\n\f\r />][^\t\n\f\r />=]*)(?:[\t\n\f\r ]*=[\t\n\f\r ]*(?:"([^"]*)"|'([^']*)'|([^\t\n\f\r >]*)))?/y
// A start tag in the accepted form: '<img src="a" alt=\'b\' />', but not "<p class=a>".
const PLAIN_START =
  /^<[A-Za-z][A-Za-z0-9-]*(?:[\t\n\r ]+[A-Za-z_:][-A-Za-z0-9_.:]*(?:="[^"]*"|='[^']*')?)*[\t\n\r ]*\/?>$/
// An end tag in the accepted form: "</p>".
const PLAIN_END = /^<\/[A-Za-z][A-Za-z0-9-]*[\t\n\r ]*>$/
// A browser may read the content of these as text or as markup, so it may hold no "<".
const TEXT_ONLY = new Set(['style', 'title', 'textarea', 'iframe'])
const FORBIDDEN = new Set(
  (
    'noscript noembed noframes plaintext xmp base object embed applet frame frameset portal ' +
    'fencedframe handler listener animate animatetransform animatemotion set discard'
  ).split(' '),
)
const LOADING = new Set(
  (
    'src href poster background data action formaction icon lowsrc dynsrc manifest codebase ' +
    'archive classid profile usemap'
  ).split(' '),
)
// Attributes whose value a browser reads as CSS.
const STYLED = new Set(
  'style fill stroke filter mask clip-path cursor marker marker-start marker-mid marker-end color-profile'.split(
    ' ',
  ),
)
const BINARY =
  /^(image\/(png|jpeg|gif|webp|avif|x-icon)|font\/(ttf|otf|woff2?)|(audio|video)\/(mp4|webm|ogg|mpeg|wav))$/

function report(context: Context, kind: FindingKind, detail: string): void {
  context.scan.findings.push({ kind, where: context.where, detail })
}

const newDocument = (framed: boolean): DocumentState => ({
  framed,
  inHead: true,
  declaresCharset: false,
  lookupsOff: false,
  linksToWeb: false,
})

function tooDeep(context: Context): boolean {
  if (context.depth <= MAX_DEPTH) return false
  report(context, 'unreadable', 'nested too deeply')
  return true
}

function matchAt(pattern: RegExp, source: string, at: number): RegExpExecArray | null {
  pattern.lastIndex = at
  return pattern.exec(source)
}

const nest = (context: Context, step: string): Context => ({
  ...context,
  where: `${context.where} > ${step}`,
  depth: context.depth + 1,
})

function decodeUtf8(bytes: Uint8Array, context: Context): string {
  let text: string
  try {
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
  } catch {
    report(context, 'unreadable', 'not valid UTF-8')
    // Read on, so that what can still be seen is reported too.
    text = new TextDecoder().decode(bytes)
  }
  if (CONTROL.test(text)) report(context, 'unreadable', 'control character')
  return text
}

function isAcceptedCodePoint(code: number): boolean {
  const isTabOrLineBreak = [9, 10, 13].includes(code)
  const isPrintableAscii = code >= 32 && code < 127
  const isSurrogate = code >= 0xd800 && code <= 0xdfff
  const isBeyondControls = code >= 160 && code <= 0x10ffff && !isSurrogate
  return isTabOrLineBreak || isPrintableAscii || isBeyondControls
}

function decodeReferences(text: string, context: Context): string {
  return text.replace(REFERENCE, (written, accepted: string | undefined) => {
    const refuse = () => {
      report(context, 'markup', `character reference not accepted: ${written.slice(0, 40)}`)
      return written
    }
    const isUnlistedSpelling = accepted === undefined
    if (isUnlistedSpelling) return refuse()
    if (!accepted.startsWith('#')) return NAMED[accepted as keyof typeof NAMED]
    const digits = accepted.slice(1)
    const code = digits.startsWith('x') ? parseInt(digits.slice(1), 16) : Number(digits)
    return isAcceptedCodePoint(code) ? String.fromCodePoint(code) : refuse()
  })
}

// A split on a captured group puts each capture, here a "%41", at an odd index.
const percentBytes = (text: string): Buffer =>
  Buffer.concat(
    text
      .split(/(%[\dA-Fa-f]{2})/)
      .map((part, i) => (i % 2 ? Buffer.from([Number(`0x${part.slice(1)}`)]) : Buffer.from(part))),
  )

// A loop, because a pattern anchored at the end takes quadratic time on a long run inside the text.
function trimEnd(text: string, isDropped: (character: string) => boolean): string {
  let end = text.length
  while (end > 0 && isDropped(text.charAt(end - 1))) end--
  return text.slice(0, end)
}

const isSpaceOrControl = (character: string): boolean => character <= ' '

// As a browser does before it reads the scheme.
function trimAddress(value: string): string {
  const text = value.replace(/[\t\n\r]/g, '')
  let start = 0
  while (start < text.length && isSpaceOrControl(text.charAt(start))) start++
  return trimEnd(text.slice(start), isSpaceOrControl)
}

// Long enough to show the host and path of a usual address, short enough that a data URL does not
// flood a report.
const SHOWN_ADDRESS_CHARS = 200

/** An address cut to a length that a finding can carry. */
export const shortAddress = (address: string): string => address.slice(0, SHOWN_ADDRESS_CHARS)

function refuseAddress(address: string, context: Context): void {
  const script = /^(javascript|vbscript):/i.test(address)
  report(context, script ? 'script' : 'load', `address not allowed: ${shortAddress(address)}`)
}

/** Reports an address attribute that is a bare fragment in a frame; true when it did. */
function reportFrameFragment(value: string, context: Context): boolean {
  const address = trimAddress(value)
  // WebKit resolves a bare fragment link in a frame against the parent file, and loads that file.
  // Every address attribute is held to the same rule, to be safe.
  const isBareInFrame = context.document.framed && address.startsWith('#')
  if (isBareInFrame) report(context, 'load', `bare fragment in a frame: ${shortAddress(address)}`)
  return isBareInFrame
}

/** An address a person may follow by clicking. It loads nothing by itself. */
function checkLink(value: string, context: Context): void {
  if (reportFrameFragment(value, context)) return
  const address = trimAddress(value)
  if (/^https?:/i.test(address)) context.document.linksToWeb = true
  if (!/^(https?:|mailto:|tel:|#|about:srcdoc#)/i.test(address)) refuseAddress(address, context)
}

/** An address a browser may load without being asked, in an attribute or in CSS. */
function checkLoad(value: string, context: Context): void {
  const address = trimAddress(value)
  if (/^data:/i.test(address)) scanDataAddress(address, nest(context, 'data:'))
  else if (!/^(#|about:srcdoc#)/i.test(address)) refuseAddress(address, context)
}

// CSS goes to checkLoad directly: "url(#id)" names an element of its own document.
function checkLoadingAttribute(value: string, context: Context): void {
  if (!reportFrameFragment(value, context)) checkLoad(value, context)
}

function scanDataAddress(address: string, context: Context): void {
  if (tooDeep(context)) return
  const parts = /^data:([^,]*),(.*)$/is.exec(address)
  if (!parts) {
    report(context, 'unreadable', 'data: address without a comma')
    return
  }
  const [type = '', ...parameters] = (parts[1] ?? '').toLowerCase().split(';')
  const base64 = parameters.at(-1) === 'base64'
  if (base64) parameters.pop()
  if (parameters.some((parameter) => parameter !== 'charset=utf-8'))
    report(context, 'unreadable', 'data: parameter not accepted')
  let bytes = percentBytes(parts[2] ?? '')
  if (base64) {
    const code = bytes
      .toString('latin1')
      .replace(/#.*$/s, '')
      .replace(/[\t\n\f\r ]/g, '')
    if (!/^[A-Za-z0-9+/]*={0,2}$/.test(code) || code.replace(/=+$/, '').length % 4 === 1)
      report(context, 'unreadable', 'broken base64')
    bytes = Buffer.from(code, 'base64')
  }
  context.scan.readings.push({ where: context.where, text: bytes.toString('utf8') })
  if (type === 'text/css') scanCss(decodeUtf8(bytes, context), context)
  else if (type === 'image/svg+xml') scanMarkup(decodeUtf8(bytes, context), context)
  else if (!BINARY.test(type))
    report(context, 'load', `data: type not allowed: ${type || '(none)'}`)
}

const unescapeCss = (text: string): string =>
  text.replace(
    /\\(?:([\dA-Fa-f]{1,6})(?:\r\n|[\t\n\f\r ])?|(\r\n|[\n\f\r])|([\s\S]))/g,
    (_, hex: string | undefined, newline: string | undefined, other: string | undefined) => {
      if (!hex) return newline ? '' : (other ?? '')
      const code = Number(`0x${hex}`)
      return String.fromCodePoint(code > 0 && code <= 0x10ffff ? code : 0xfffd)
    },
  )

// The patterns that read CSS are unrolled: no text can be matched in two ways, so input that never
// ends fails in linear time.
const ESCAPE = String.raw`\\(?:[\dA-Fa-f]{1,6}[\t\n\f\r ]|[^\n\f\r])` // "\41 " or "\)"
const WORD = String.raw`[-@\w\u0080-\uffff]` // a character of "url" or "@import"
const BARE = String.raw`[^)"'(\\\t\n\f\r ]` // a character of the address in "url(a.png)"
const SPACE = String.raw`[\t\n\f\r ]`
/** One or more characters of a class or escapes, such as "u\72 l". */
const run = (plain: string) => `(?:${plain}|${ESCAPE})${plain}*(?:${ESCAPE}${plain}*)*`
/** A string between two of the mark, such as "a \" b"; the group holds what is between. */
const quoted = (mark: string) =>
  String.raw`${mark}([^${mark}\\\n\f\r]*(?:\\[\s\S][^${mark}\\\n\f\r]*)*)${mark}`
const CSS_TOKEN = new RegExp(
  [
    String.raw`(\/\*[\s\S]*?\*\/|${SPACE}+)`, // a comment "/* a */", or spaces
    quoted('"'), // "a"
    quoted("'"), // 'a'
    String.raw`(\/\*|["'])`, // a comment or string that never ends
    String.raw`(${run(WORD)})(\()?`, // a word "red", or a function's name and "(" as in "url("
    String.raw`([\s\S])`, // any other character, such as "{" or ")"
  ].join('|'),
  'y',
)
// What follows "url(" when no quote does: "a.png)" or " )".
const BARE_URL = new RegExp(String.raw`${SPACE}*(?:(${run(BARE)})${SPACE}*)?\)`, 'y')
const QUOTE_NEXT = /[\t\n\f\r ]*["']/y // the ' "' in 'url( "a.png")'
// Words that may stand between the parts of generated content and add no text to it.
const ADDS_NO_TEXT = new Set(['no-open-quote', 'no-close-quote'])
// Functions whose strings are addresses: "url", "image-set", "-webkit-cross-fade".
const FETCHING = /^(url|src|image|(-webkit-)?(image-set|cross-fade))$/

/** One "(" still open. */
interface Parenthesis {
  /** The function it belongs to; empty when no name stands before it. */
  name: string
  /** Whether it, or one around it, belongs to a function whose strings are addresses. */
  isWithinFetching: boolean
}

// The answer is kept on each entry, because asking the whole stack at every string takes quadratic
// time on deeply nested input.
function openParenthesis(name: string, open: Parenthesis[]): void {
  const isWithinFetching = FETCHING.test(name) || (open.at(-1)?.isWithinFetching ?? false)
  open.push({ name, isWithinFetching })
}

// The string in type("image/png"), inside image-set(), names a format and is no address.
function isInFetchingFunction(open: readonly Parenthesis[]): boolean {
  const innermost = open.at(-1)
  return innermost !== undefined && innermost.name !== 'type' && innermost.isWithinFetching
}

/** Takes in a function that starts at `at`, just past its "("; null when it cannot be read. */
function openFunction(
  name: string,
  source: string,
  at: number,
  open: Parenthesis[],
  context: Context,
): number | null {
  if (/^(var|attr|if|env)$/.test(name) && isInFetchingFunction(open))
    report(context, 'load', `${name}() inside a function that loads`)
  if (name !== 'url' || matchAt(QUOTE_NEXT, source, at)) {
    openParenthesis(name, open)
    return at
  }
  const bare = matchAt(BARE_URL, source, at)
  if (!bare) {
    report(context, 'unreadable', 'CSS url() that cannot be read')
    return null
  }
  checkLoad(unescapeCss(bare[1] ?? ''), context)
  return at + bare[0].length
}

function scanCss(source: string, context: Context): void {
  context.scan.readings.push({ where: context.where, text: unescapeCss(source) })
  // Strings that stand side by side, joined as a browser joins the parts of generated content.
  const adjacentStrings = { where: context.where, text: '' }
  context.scan.readings.push(adjacentStrings)
  const open: Parenthesis[] = []
  let expectsImportAddress = false
  let at = 0
  while (at < source.length) {
    const token = matchAt(CSS_TOKEN, source, at)
    if (!token) {
      report(context, 'unreadable', 'CSS that cannot be read')
      return
    }
    at += token[0].length
    const [, spaceOrComment, double, single, unended, word, parenAfterWord, symbol] = token
    if (spaceOrComment) continue
    const string = double ?? single
    const name = word ? unescapeCss(word).toLowerCase() : ''
    if (string !== undefined) adjacentStrings.text += unescapeCss(string)
    else if (!ADDS_NO_TEXT.has(name)) adjacentStrings.text += '\n'
    if (expectsImportAddress && string === undefined && !(parenAfterWord && name === 'url'))
      report(context, 'load', '@import of something that is not an address')
    if (unended || symbol === '\\') {
      report(context, 'unreadable', 'CSS that cannot be read')
      return
    }
    if (string !== undefined && (expectsImportAddress || isInFetchingFunction(open)))
      checkLoad(unescapeCss(string), context)
    expectsImportAddress = name === '@import'
    if (name === '@charset') report(context, 'unreadable', 'CSS declares its own encoding')
    if (parenAfterWord) {
      const next = openFunction(name, source, at, open, context)
      if (next === null) return
      at = next
    } else if (symbol === '(') openParenthesis('', open)
    else if (symbol === ')') open.pop()
  }
}

// One entry of a srcset, such as ", a.png 2x": an address, then its descriptor. An address runs to
// the next space and may hold commas, as data: addresses do.
const SRCSET_ENTRY = /[\t\n\f\r ,]*([^\t\n\f\r ]+)([^,]*)/y

function checkSrcset(value: string, context: Context): void {
  let found = matchAt(SRCSET_ENTRY, value, 0)
  while (found) {
    const [entry, address = '', descriptor = ''] = found
    checkLoadingAttribute(
      trimEnd(address, (character) => character === ','),
      context,
    )
    // A trailing comma ends the entry, so what was read as its descriptor is the next entry.
    const next = found.index + entry.length - (address.endsWith(',') ? descriptor.length : 0)
    found = matchAt(SRCSET_ENTRY, value, next)
  }
}

function checkAttribute(element: string, name: string, value: string, context: Context): void {
  const local = name.slice(name.lastIndexOf(':') + 1)
  if (name.startsWith('on')) report(context, 'script', `event handler ${name}`)
  else if (name === 'ping' || name === 'attributionsrc' || name === 'xml:base')
    report(context, 'load', `attribute ${name}`)
  else if (local === 'href' && (element === 'a' || element === 'area')) checkLink(value, context)
  else if (LOADING.has(local)) checkLoadingAttribute(value, context)
  else if (name === 'srcset' || name === 'imagesrcset') checkSrcset(value, context)
  else if (STYLED.has(name)) scanCss(value, context)
  else if (name === 'srcdoc') {
    if (element !== 'iframe') report(context, 'markup', `srcdoc on ${element}`)
    scanMarkup(value, nest(context, 'srcdoc'), true)
  } else if (name === 'shadowroot') report(context, 'markup', 'attribute shadowroot')
  else if (name === 'shadowrootmode' && value.toLowerCase() !== 'open')
    report(context, 'closed-root', `shadow root mode ${value}`)
}

function checkMeta(values: Map<string, string>, context: Context): void {
  const charset = values.get('charset')
  if (charset !== undefined && charset.toLowerCase() !== 'utf-8')
    report(context, 'unreadable', `declared encoding ${charset}`)
  const equivalent = values.get('http-equiv')?.toLowerCase()
  if (equivalent === undefined || equivalent === 'content-security-policy') return
  if (equivalent === 'refresh') {
    report(context, 'load', 'refresh tag')
    return
  }
  if (equivalent !== 'x-dns-prefetch-control' || values.get('content') !== 'off') {
    report(context, 'markup', `meta http-equiv ${equivalent}`)
    return
  }
  context.document.lookupsOff ||= context.document.inHead
}

function checkElement(tag: Tag, context: Context): void {
  const { name } = tag
  if (name === 'script') report(context, 'script', 'script element')
  if (FORBIDDEN.has(name)) report(context, 'markup', `element ${name}`)
  const values = new Map<string, string>()
  for (const [key, raw] of tag.attributes) {
    const value = decodeReferences(raw, context)
    const at = `${context.where} <${name} ${key}>`
    if (values.has(key)) report(context, 'markup', `repeated attribute ${key}`)
    values.set(key, value)
    context.scan.readings.push({ where: at, text: value })
    checkAttribute(name, key, value, { ...context, where: at })
  }
  if (!IN_HEAD.has(name)) context.document.inHead = false
  if (values.has('charset')) {
    if (name !== 'meta' || context.document.declaresCharset)
      report(context, 'unreadable', `another charset attribute, on ${name}`)
    context.document.declaresCharset ||= name === 'meta'
  }
  if (name === 'meta') checkMeta(values, context)
  const rel = values.get('rel')?.trim().toLowerCase()
  if (name === 'link' && rel !== 'stylesheet' && rel !== 'icon')
    report(context, 'load', `link relation ${rel ?? '(none)'}`)
  if (name === 'iframe' && values.get('sandbox') !== '')
    report(context, 'markup', 'frame without an empty sandbox attribute')
}

/** Reads the tag at `from` the way a browser's tokenizer does. */
function readTag(source: string, from: number): Tag | 'no tag' | 'unterminated' {
  const open = matchAt(OPEN, source, from)
  if (!open) return 'no tag'
  const attributes: [string, string][] = []
  let at = from + open[0].length
  while (at < source.length) {
    at += matchAt(BETWEEN, source, at)?.[0].length ?? 0
    if (source[at] === '>') {
      const name = (open[2] ?? '').toLowerCase()
      return { source: source.slice(from, at + 1), end: open[1] === '/', name, attributes }
    }
    const found = matchAt(ATTRIBUTE, source, at)
    if (!found) break
    at += found[0].length
    attributes.push([(found[1] ?? '').toLowerCase(), found[2] ?? found[3] ?? found[4] ?? ''])
  }
  return 'unterminated'
}

/** Checks what follows the start tag of a text-only element, from `at` to the next "<". */
function checkTextOnlyContent(tag: Tag, source: string, at: number, context: Context): void {
  const close = source.indexOf('<', at)
  const content = source.slice(at, close < 0 ? source.length : close)
  const closing = new RegExp(`</${tag.name}[\\t\\n\\r ]*>`, 'iy') // "</style >"
  if (tag.source.endsWith('/>') || close < 0 || !matchAt(closing, source, close))
    report(context, 'markup', `${tag.name} is not closed right after its text`)
  if (tag.name !== 'style') return
  scanCss(content, nest(context, 'style'))
  // Inside SVG, a browser decodes references in a style element before it reads the CSS.
  const decoded = decodeReferences(content, context)
  if (decoded !== content) scanCss(decoded, nest(context, 'style'))
}

function scanMarkup(source: string, outer: Context, framed = false): void {
  const context = { ...outer, document: newDocument(framed) }
  if (tooDeep(context)) return
  let documentText = ''
  let isTextOnlyContent = false
  let at = /^<!doctype html>/i.exec(source)?.[0].length ?? 0
  while (at < source.length) {
    const next = source.indexOf('<', at)
    const text = decodeReferences(source.slice(at, next < 0 ? source.length : next), context)
    documentText += text
    // Text ends the head, unless it is the content of a text-only element: a title or style element
    // stays in the head, and the start tag of a textarea or iframe has ended it already.
    if (!isTextOnlyContent && NOT_HTML_SPACE.test(text)) context.document.inHead = false
    isTextOnlyContent = false
    if (next < 0) break
    const tag = readTag(source, next)
    if (tag === 'unterminated') {
      // The rest of the source is inside this tag; reading it again from each "<" takes too long.
      report(context, 'markup', 'a tag never ends')
      break
    }
    if (tag === 'no tag') {
      report(
        context,
        'markup',
        `comment, declaration or loose "<": ${source.slice(next, next + 20)}`,
      )
      at = next + 1
      continue
    }
    if (!(tag.end ? PLAIN_END : PLAIN_START).test(tag.source))
      report(context, 'markup', `tag not in the plain form: ${tag.source.slice(0, 40)}`)
    at = next + tag.source.length
    if (tag.end) {
      if (ENDS_HEAD.has(tag.name)) context.document.inHead = false
      continue
    }
    checkElement(tag, context)
    isTextOnlyContent = TEXT_ONLY.has(tag.name)
    if (isTextOnlyContent) checkTextOnlyContent(tag, source, at, context)
  }
  if (context.document.linksToWeb && !context.document.lookupsOff)
    report(context, 'load', 'web link without the meta tag in the head that turns name lookups off')
  // Joined, so that tags in the middle of a word do not hide it.
  context.scan.readings.push({ where: `${context.where} text`, text: documentText })
}

// The query of an address may write a space as "+", so the text is searched read that way too.
const holds = (text: string, secret: string): boolean =>
  text.includes(secret) || text.replaceAll('+', ' ').includes(secret)

/** The text read from its end, as a bidirectional override or a reversed row shows it. */
export const backToFront = (text: string): string => [...text].reverse().join('')

export function refuseEmptySecret(secrets: readonly string[]): void {
  if (secrets.includes('')) throw new Error('an empty secret would match every file')
}

/**
 * Reports which of the secrets a reading holds, as written or percent-encoded, each once and at the
 * first reading that holds it. A reading encoded more often than the search decodes is reported as
 * unreadable. Throws on an empty secret.
 */
export function findSecrets(secrets: readonly string[], readings: readonly Reading[]): Finding[] {
  refuseEmptySecret(secrets)
  if (secrets.length === 0) return []
  const findings: Finding[] = []
  const foundAt = new Map<string, string>()
  for (const { where, text } of readings) {
    let decoded = text
    for (let round = 0; ; round++) {
      for (const secret of secrets)
        if (!foundAt.has(secret) && holds(decoded, secret)) foundAt.set(secret, where)
      const next = percentBytes(decoded).toString('utf8')
      if (next === decoded) break
      if (round === MAX_DECODINGS) {
        findings.push({ kind: 'unreadable', where, detail: 'percent-encoded too many times' })
        break
      }
      decoded = next
    }
  }
  secrets.forEach((secret, number) => {
    const where = foundAt.get(secret)
    if (where) findings.push({ kind: 'secret', where, detail: `secret ${number + 1}` })
  })
  return findings
}

/**
 * Reports what a saved file holds that could run code or load something, and which of the planted
 * secrets can be read from it. An empty list does not show that a browser stays quiet.
 */
export function scanFile(bytes: Uint8Array, secrets: readonly string[] = []): Finding[] {
  const scan: Scan = { findings: [], readings: [] }
  const context: Context = { scan, where: 'file', depth: 0, document: newDocument(false) }
  const source = decodeUtf8(bytes, context)
  const prologue = PROLOGUE.exec(source.slice(0, ENCODING_PRESCAN_BYTES))?.[0]
  if (!prologue || Buffer.byteLength(prologue) > ENCODING_PRESCAN_BYTES)
    report(context, 'unreadable', 'does not start by declaring a doctype and UTF-8')
  scan.readings.push({ where: 'file bytes', text: source })
  try {
    scanMarkup(source, context)
  } catch (error) {
    // A very long or deep input can exhaust the stack; a file only partly read must not pass.
    if (!(error instanceof RangeError)) throw error
    report(context, 'unreadable', `too large to read: ${error.message}`)
  }
  return [...scan.findings, ...findSecrets(secrets, scan.readings)]
}
