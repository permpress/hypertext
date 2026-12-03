// A static scan of a saved file. It accepts only a narrow, plainly written form of HTML, so its own
// small reader and a browser agree on where every tag is. A tree parser is not used: browsers keep
// elements that tree parsers drop. Anything outside the form is a finding.

export type FindingKind = 'unreadable' | 'markup' | 'closed-root' | 'script' | 'load' | 'secret'

export interface Finding {
  kind: FindingKind
  where: string
  detail: string
}

interface Scan {
  findings: Finding[]
  /** Every decoded reading of the file, for the secret search. */
  readings: { where: string; text: string }[]
}

/** What one HTML or SVG document, framed or not, has shown so far. */
interface Document {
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
  document: Document
}

interface Tag {
  source: string
  end: boolean
  name: string
  attributes: [string, string][]
}

const MAX_DEPTH = 8
// Each decoding shortens the text, so the bound only limits the time a hostile file can take.
const MAX_DECODINGS = 32
// Only the named references a serializer needs; a browser knows many more spellings.
const NAMED: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: '\u00a0',
}
const REFERENCE = new RegExp(
  `&(?=[#A-Za-z0-9])(?:(${Object.keys(NAMED).join('|')}|#\\d{1,7}|#x[\\dA-Fa-f]{1,6});|#?[A-Za-z0-9]*;?)`,
  'g',
)
// Elements that leave a browser in the head of a document.
const IN_HEAD = new Set(['html', 'head', 'meta', 'title', 'style', 'link', 'base'])
const CONTROL = /(?![\t\n\r])\p{Cc}/u
// The declared encoding must come first, so that no browser guesses another one.
const PROLOGUE =
  /^<!doctype html>[\t\n\r ]*<html(?:[\t\n\r ]+[^\t\n\r "'<>/=]+(?:="[^"<>]*")?)*[\t\n\r ]*>[\t\n\r ]*<head>[\t\n\r ]*<meta charset="utf-8">/i
const OPEN = /<(\/?)([A-Za-z][^\t\n\f\r />]*)/y
const BETWEEN = /[\t\n\f\r /]*/y
const ATTRIBUTE =
  /([^\t\n\f\r />][^\t\n\f\r />=]*)(?:[\t\n\f\r ]*=[\t\n\f\r ]*(?:"([^"]*)"|'([^']*)'|([^\t\n\f\r >]*)))?/y
const PLAIN_START =
  /^<[A-Za-z][A-Za-z0-9-]*(?:[\t\n\r ]+[A-Za-z_:][-A-Za-z0-9_.:]*(?:="[^"]*"|='[^']*')?)*[\t\n\r ]*\/?>$/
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

const newDocument = (framed: boolean): Document => ({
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

function decodeReferences(text: string, context: Context): string {
  return text.replace(REFERENCE, (whole, reference: string | undefined) => {
    if (reference && !reference.startsWith('#')) return NAMED[reference] ?? whole
    const digits = reference?.slice(1) ?? ''
    const code = digits.startsWith('x') ? parseInt(digits.slice(1), 16) : Number(digits)
    const printable = code >= 160 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff)
    if ([9, 10, 13].includes(code) || (code >= 32 && code < 127) || printable)
      return String.fromCodePoint(code)
    report(context, 'markup', `character reference not accepted: ${whole.slice(0, 40)}`)
    return whole
  })
}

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

function refuseAddress(address: string, context: Context): void {
  const script = /^(javascript|vbscript):/i.test(address)
  report(context, script ? 'script' : 'load', `address not allowed: ${address.slice(0, 80)}`)
}

/** An address the reader may follow. It loads nothing by itself. */
function checkLink(value: string, context: Context): void {
  const address = trimAddress(value)
  if (/^https?:/i.test(address)) context.document.linksToWeb = true
  // WebKit resolves a bare fragment in a frame against the parent file, and loads that file.
  if (context.document.framed && address.startsWith('#'))
    report(context, 'load', `bare fragment link in a frame: ${address.slice(0, 80)}`)
  else if (!/^(https?:|mailto:|tel:|#|about:srcdoc#)/i.test(address))
    refuseAddress(address, context)
}

/** An address a browser may load without being asked. */
function checkLoad(value: string, context: Context): void {
  const address = trimAddress(value)
  if (/^data:/i.test(address)) scanDataAddress(address, nest(context, 'data:'))
  else if (!/^(#|about:srcdoc#)/i.test(address)) refuseAddress(address, context)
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
const ESCAPE = String.raw`\\(?:[\dA-Fa-f]{1,6}[\t\n\f\r ]|[^\n\f\r])`
const WORD = String.raw`[-@\w\u0080-￿]`
const BARE = String.raw`[^)"'(\\\t\n\f\r ]`
const SPACE = String.raw`[\t\n\f\r ]`
/** One or more characters of a class or escapes. */
const run = (plain: string) => `(?:${plain}|${ESCAPE})${plain}*(?:${ESCAPE}${plain}*)*`
const quoted = (mark: string) =>
  String.raw`${mark}([^${mark}\\\n\f\r]*(?:\\[\s\S][^${mark}\\\n\f\r]*)*)${mark}`
const CSS_TOKEN = new RegExp(
  [
    String.raw`(\/\*[\s\S]*?\*\/|${SPACE}+)`,
    quoted('"'),
    quoted("'"),
    String.raw`(\/\*|["'])`,
    String.raw`(${run(WORD)})(\()?`,
    String.raw`([\s\S])`,
  ].join('|'),
  'y',
)
const BARE_URL = new RegExp(String.raw`${SPACE}*(?:(${run(BARE)})${SPACE}*)?\)`, 'y')
const QUOTE_NEXT = /[\t\n\f\r ]*["']/y
const FETCHING = /^(url|src|image|(-webkit-)?(image-set|cross-fade))$/

function scanCss(source: string, context: Context): void {
  context.scan.readings.push({ where: context.where, text: unescapeCss(source) })
  // Strings that stand side by side, joined as a browser joins the parts of generated content.
  const joined = { where: context.where, text: '' }
  context.scan.readings.push(joined)
  const open: string[] = []
  const fetching = () => open.at(-1) !== 'type' && open.some((name) => FETCHING.test(name))
  let imported = false
  let at = 0
  while (at < source.length) {
    const token = matchAt(CSS_TOKEN, source, at)
    if (!token) {
      report(context, 'unreadable', 'CSS that cannot be read')
      return
    }
    at += token[0].length
    const [, space, double, single, broken, word, call, other] = token
    if (space) continue
    const string = double ?? single
    joined.text += string === undefined ? '\n' : unescapeCss(string)
    const name = word ? unescapeCss(word).toLowerCase() : ''
    if (imported && string === undefined && !(call && name === 'url'))
      report(context, 'load', '@import of something that is not an address')
    if (broken || other === '\\') {
      report(context, 'unreadable', 'CSS that cannot be read')
      return
    }
    if (string !== undefined && (imported || fetching())) checkLoad(unescapeCss(string), context)
    imported = name === '@import'
    if (name === '@charset') report(context, 'unreadable', 'CSS declares its own encoding')
    if (call) {
      if (/^(var|attr|if|env)$/.test(name) && fetching())
        report(context, 'load', `${name}() inside a function that loads`)
      if (name === 'url' && !matchAt(QUOTE_NEXT, source, at)) {
        const bare = matchAt(BARE_URL, source, at)
        if (!bare) {
          report(context, 'unreadable', 'CSS url() that cannot be read')
          return
        }
        at += bare[0].length
        checkLoad(unescapeCss(bare[1] ?? ''), context)
      } else open.push(name)
    } else if (other === '(') open.push('')
    else if (other === ')') open.pop()
  }
}

// An address runs to the next space and may hold commas, as data: addresses do.
const CANDIDATE = /[\t\n\f\r ,]*([^\t\n\f\r ]+)([^,]*)/y

function checkSrcset(value: string, context: Context): void {
  let found = matchAt(CANDIDATE, value, 0)
  while (found) {
    const [whole, address = '', rest = ''] = found
    checkLoad(
      trimEnd(address, (character) => character === ','),
      context,
    )
    // A trailing comma ends the candidate, so what follows is the next address.
    const next = found.index + whole.length - (address.endsWith(',') ? rest.length : 0)
    found = matchAt(CANDIDATE, value, next)
  }
}

function checkAttribute(element: string, name: string, value: string, context: Context): void {
  const local = name.slice(name.lastIndexOf(':') + 1)
  if (name.startsWith('on')) report(context, 'script', `event handler ${name}`)
  else if (name === 'ping' || name === 'attributionsrc' || name === 'xml:base')
    report(context, 'load', `attribute ${name}`)
  else if (local === 'href' && (element === 'a' || element === 'area')) checkLink(value, context)
  else if (LOADING.has(local)) checkLoad(value, context)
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
  if (equivalent === 'x-dns-prefetch-control' && values.get('content') === 'off')
    context.document.lookupsOff ||= context.document.inHead
  if (equivalent === undefined || equivalent === 'content-security-policy') return
  if (equivalent === 'refresh') report(context, 'load', 'refresh tag')
  else if (equivalent !== 'x-dns-prefetch-control' || values.get('content') !== 'off')
    report(context, 'markup', `meta http-equiv ${equivalent}`)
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

/** Reads one tag the way a browser's tokenizer does; null when no complete tag starts here. */
function readTag(source: string, from: number): Tag | null {
  const open = matchAt(OPEN, source, from)
  if (!open) return null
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
  return null
}

function scanMarkup(source: string, outer: Context, framed = false): void {
  const context = { ...outer, document: newDocument(framed) }
  if (tooDeep(context)) return
  let shown = ''
  let textOnly = false
  let at = /^<!doctype html>/i.exec(source)?.[0].length ?? 0
  while (at < source.length) {
    const next = source.indexOf('<', at)
    const text = decodeReferences(source.slice(at, next < 0 ? source.length : next), context)
    shown += text
    // Text outside a title or style element ends the head.
    if (!textOnly && text.trim()) context.document.inHead = false
    textOnly = false
    if (next < 0) break
    const tag = readTag(source, next)
    if (!tag && matchAt(OPEN, source, next)) {
      // The rest of the source is inside this tag; reading it again from each "<" takes too long.
      report(context, 'markup', 'a tag never ends')
      break
    }
    if (!tag) {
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
      if (tag.name === 'head') context.document.inHead = false
      continue
    }
    checkElement(tag, context)
    textOnly = TEXT_ONLY.has(tag.name)
    if (!textOnly) continue
    const close = source.indexOf('<', at)
    const content = source.slice(at, close < 0 ? source.length : close)
    const closing = new RegExp(`</${tag.name}[\\t\\n\\r ]*>`, 'iy')
    if (tag.source.endsWith('/>') || close < 0 || !matchAt(closing, source, close))
      report(context, 'markup', `${tag.name} is not closed right after its text`)
    if (tag.name === 'style') {
      scanCss(content, nest(context, 'style'))
      // Inside SVG, a browser decodes references in a style element before it reads the CSS.
      const decoded = decodeReferences(content, context)
      if (decoded !== content) scanCss(decoded, nest(context, 'style'))
    }
  }
  if (context.document.linksToWeb && !context.document.lookupsOff)
    report(context, 'load', 'web link without the meta tag in the head that turns name lookups off')
  // Joined, so that tags in the middle of a word do not hide it.
  context.scan.readings.push({ where: `${context.where} text`, text: shown })
}

const holds = (text: string, secret: string): boolean =>
  text.includes(secret) || text.replaceAll('+', ' ').includes(secret)

function findSecrets(scan: Scan, secrets: readonly string[], context: Context): void {
  if (secrets.includes('')) throw new Error('an empty secret would match every file')
  if (secrets.length === 0) return
  const found = new Map<string, string>()
  for (const { where, text } of scan.readings) {
    let reading = text
    for (let round = 0; ; round++) {
      for (const secret of secrets)
        if (!found.has(secret) && holds(reading, secret)) found.set(secret, where)
      const next = percentBytes(reading).toString('utf8')
      if (next === reading) break
      if (round === MAX_DECODINGS) {
        report({ ...context, where }, 'unreadable', 'percent-encoded too many times')
        break
      }
      reading = next
    }
  }
  secrets.forEach((secret, number) => {
    const where = found.get(secret)
    if (where) report({ ...context, where }, 'secret', `secret ${number + 1}`)
  })
}

/**
 * Reports what a saved file holds that could run code or load something, and which of the planted
 * secrets can be read from it. An empty list does not show that a browser stays quiet.
 */
export function scanFile(bytes: Uint8Array, secrets: readonly string[] = []): Finding[] {
  const scan: Scan = { findings: [], readings: [] }
  const context: Context = { scan, where: 'file', depth: 0, document: newDocument(false) }
  const source = decodeUtf8(bytes, context)
  const prologue = PROLOGUE.exec(source.slice(0, 1024))?.[0]
  if (!prologue || Buffer.byteLength(prologue) > 1024)
    report(context, 'unreadable', 'does not start by declaring a doctype and UTF-8')
  scan.readings.push({ where: 'file bytes', text: source })
  try {
    scanMarkup(source, context)
  } catch (error) {
    // A very long or deep input can exhaust the stack; a file only partly read must not pass.
    if (!(error instanceof RangeError)) throw error
    report(context, 'unreadable', `too large to read: ${error.message}`)
  }
  findSecrets(scan, secrets, context)
  return scan.findings
}
