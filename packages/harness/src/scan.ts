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

interface Place {
  scan: Scan
  where: string
  depth: number
}

interface Tag {
  source: string
  end: boolean
  name: string
  attributes: [string, string][]
}

const MAX_DEPTH = 8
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

function report(place: Place, kind: FindingKind, detail: string): void {
  place.scan.findings.push({ kind, where: place.where, detail })
}

const inside = (place: Place, step: string): Place => ({
  ...place,
  where: `${place.where} > ${step}`,
  depth: place.depth + 1,
})

function utf8(bytes: Uint8Array, place: Place): string {
  let text: string
  try {
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
  } catch {
    report(place, 'unreadable', 'not valid UTF-8')
    // Read on, so that what can still be seen is reported too.
    text = new TextDecoder().decode(bytes)
  }
  if (CONTROL.test(text)) report(place, 'unreadable', 'control character')
  return text
}

// Only the references a serializer needs are accepted; a browser knows many more spellings.
function decode(text: string, place: Place): string {
  const named: Record<string, string> = {
    amp: '&',
    lt: '<',
    gt: '>',
    quot: '"',
    apos: "'",
    nbsp: '\u00a0',
  }
  return text.replace(
    /&(?=[#A-Za-z0-9])(?:(amp|lt|gt|quot|apos|nbsp|#\d{1,7}|#x[\dA-Fa-f]{1,6});)?/g,
    (whole, reference: string | undefined) => {
      if (reference && !reference.startsWith('#')) return named[reference] ?? whole
      const digits = reference?.slice(1) ?? ''
      const code = digits.startsWith('x') ? parseInt(digits.slice(1), 16) : Number(digits)
      const printable = code >= 160 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff)
      if ([9, 10, 13].includes(code) || (code >= 32 && code < 127) || printable)
        return String.fromCodePoint(code)
      report(place, 'markup', `character reference not accepted: ${whole}`)
      return whole
    },
  )
}

const percentBytes = (text: string): Buffer =>
  Buffer.concat(
    text
      .split(/(%[\dA-Fa-f]{2})/)
      .map((part, i) => (i % 2 ? Buffer.from([Number(`0x${part.slice(1)}`)]) : Buffer.from(part))),
  )

// As a browser does before it reads the scheme.
const trimAddress = (value: string): string =>
  value.replace(/[\t\n\r]/g, '').replace(/^[\0- ]+|[\0- ]+$/g, '')

function refuse(address: string, place: Place): void {
  const script = /^(javascript|vbscript):/i.test(address)
  report(place, script ? 'script' : 'load', `address not allowed: ${address.slice(0, 80)}`)
}

/** An address the reader may follow. It loads nothing by itself. */
function link(value: string, place: Place): void {
  const address = trimAddress(value)
  if (!/^(https?:|mailto:|tel:|#|about:srcdoc#)/i.test(address)) refuse(address, place)
}

/** An address a browser may load without being asked. */
function load(value: string, place: Place): void {
  const address = trimAddress(value)
  if (/^data:/i.test(address)) embedded(address, inside(place, 'data:'))
  else if (!/^(#|about:srcdoc#)/i.test(address)) refuse(address, place)
}

function embedded(address: string, place: Place): void {
  if (place.depth > MAX_DEPTH) {
    report(place, 'unreadable', 'nested too deeply')
    return
  }
  const parts = /^data:([^,]*),(.*)$/is.exec(address)
  if (!parts) {
    report(place, 'unreadable', 'data: address without a comma')
    return
  }
  const [type = '', ...parameters] = (parts[1] ?? '').toLowerCase().split(';')
  const base64 = parameters.at(-1) === 'base64'
  if (base64) parameters.pop()
  if (parameters.some((parameter) => parameter !== 'charset=utf-8'))
    report(place, 'unreadable', 'data: parameter not accepted')
  let bytes = percentBytes(parts[2] ?? '')
  if (base64) {
    const code = bytes
      .toString('latin1')
      .replace(/#.*$/s, '')
      .replace(/[\t\n\f\r ]/g, '')
    if (!/^[A-Za-z0-9+/]*={0,2}$/.test(code) || code.replace(/=+$/, '').length % 4 === 1)
      report(place, 'unreadable', 'broken base64')
    bytes = Buffer.from(code, 'base64')
  }
  place.scan.readings.push({ where: place.where, text: bytes.toString('utf8') })
  if (type === 'text/css') css(utf8(bytes, place), place)
  else if (type === 'image/svg+xml') markup(utf8(bytes, place), place)
  else if (!BINARY.test(type)) report(place, 'load', `data: type not allowed: ${type || '(none)'}`)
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

const CSS_TOKEN =
  /(\/\*[\s\S]*?\*\/|[\t\n\f\r ]+)|"((?:[^"\\\n\f\r]+|\\[\s\S])*)"|'((?:[^'\\\n\f\r]+|\\[\s\S])*)'|(\/\*|["'])|((?:[-@\w]+|[^\0-\x7f]+|\\(?:[\dA-Fa-f]{1,6}[\t\n\f\r ]?|[^\n\f\r]))+)(\()?|([\s\S])/y
const BARE_URL =
  /[\t\n\f\r ]*((?:[^)"'(\\\t\n\f\r ]+|\\(?:[\dA-Fa-f]{1,6}[\t\n\f\r ]?|[^\n\f\r]))*)[\t\n\f\r ]*\)/y
const QUOTE_NEXT = /[\t\n\f\r ]*["']/y
const FETCHING = /^(url|src|image|(-webkit-)?(image-set|cross-fade))$/

function css(source: string, place: Place): void {
  place.scan.readings.push({ where: place.where, text: unescapeCss(source) })
  const open: string[] = []
  const fetching = () => open.at(-1) !== 'type' && open.some((name) => FETCHING.test(name))
  let imported = false
  CSS_TOKEN.lastIndex = 0
  let at = 0
  while (at < source.length) {
    CSS_TOKEN.lastIndex = at
    const token = CSS_TOKEN.exec(source)
    if (!token) {
      report(place, 'unreadable', 'CSS that cannot be read')
      return
    }
    at = CSS_TOKEN.lastIndex
    const [, space, double, single, broken, word, call, other] = token
    if (space) continue
    const string = double ?? single
    const name = word ? unescapeCss(word).toLowerCase() : ''
    if (imported && string === undefined && !(call && name === 'url'))
      report(place, 'load', '@import of something that is not an address')
    if (broken || other === '\\') {
      report(place, 'unreadable', 'CSS that cannot be read')
      return
    }
    if (string !== undefined && (imported || fetching())) load(unescapeCss(string), place)
    imported = name === '@import'
    if (name === '@charset') report(place, 'unreadable', 'CSS declares its own encoding')
    if (call) {
      if (/^(var|attr|if|env)$/.test(name) && fetching())
        report(place, 'load', `${name}() inside a function that loads`)
      QUOTE_NEXT.lastIndex = at
      if (name === 'url' && !QUOTE_NEXT.test(source)) {
        BARE_URL.lastIndex = at
        const bare = BARE_URL.exec(source)
        if (!bare) {
          report(place, 'unreadable', 'CSS url() that cannot be read')
          return
        }
        at = BARE_URL.lastIndex
        load(unescapeCss(bare[1] ?? ''), place)
      } else open.push(name)
    } else if (other === '(') open.push('')
    else if (other === ')') open.pop()
  }
}

function srcset(value: string, place: Place): void {
  // An address runs to the next space and may hold commas, as data: addresses do.
  const candidate = /[\t\n\f\r ,]*([^\t\n\f\r ]+)([^,]*)/y
  for (let found = candidate.exec(value); found; found = candidate.exec(value)) {
    const address = found[1] ?? ''
    // A trailing comma ends the candidate, so what follows is the next address.
    if (address.endsWith(',')) candidate.lastIndex -= (found[2] ?? '').length
    load(address.replace(/,+$/, ''), place)
  }
}

function attribute(element: string, name: string, value: string, place: Place): void {
  const local = name.slice(name.lastIndexOf(':') + 1)
  if (name.startsWith('on')) report(place, 'script', `event handler ${name}`)
  else if (name === 'ping' || name === 'attributionsrc' || name === 'xml:base')
    report(place, 'load', `attribute ${name}`)
  else if (local === 'href' && (element === 'a' || element === 'area')) link(value, place)
  else if (LOADING.has(local)) load(value, place)
  else if (name === 'srcset' || name === 'imagesrcset') srcset(value, place)
  else if (STYLED.has(name)) css(value, place)
  else if (name === 'srcdoc') {
    if (element !== 'iframe') report(place, 'markup', `srcdoc on ${element}`)
    markup(value, inside(place, 'srcdoc'))
  } else if (name === 'shadowroot') report(place, 'markup', 'attribute shadowroot')
  else if (name === 'shadowrootmode' && value.toLowerCase() !== 'open')
    report(place, 'closed-root', `shadow root mode ${value}`)
}

function meta(values: Map<string, string>, place: Place): void {
  const charset = values.get('charset')
  if (charset !== undefined && charset.toLowerCase() !== 'utf-8')
    report(place, 'unreadable', `declared encoding ${charset}`)
  const equivalent = values.get('http-equiv')?.toLowerCase()
  if (equivalent === undefined || equivalent === 'content-security-policy') return
  if (equivalent === 'refresh') report(place, 'load', 'refresh tag')
  else if (equivalent !== 'x-dns-prefetch-control' || values.get('content') !== 'off')
    report(place, 'markup', `meta http-equiv ${equivalent}`)
}

function element(tag: Tag, place: Place): void {
  const { name } = tag
  if (name === 'script') report(place, 'script', 'script element')
  if (FORBIDDEN.has(name)) report(place, 'markup', `element ${name}`)
  const values = new Map<string, string>()
  for (const [key, raw] of tag.attributes) {
    const value = decode(raw, place)
    if (values.has(key)) report(place, 'markup', `repeated attribute ${key}`)
    values.set(key, value)
    place.scan.readings.push({ where: `${place.where} <${name} ${key}>`, text: value })
    attribute(name, key, value, { ...place, where: `${place.where} <${name} ${key}>` })
  }
  if (name === 'meta') meta(values, place)
  const rel = values.get('rel')?.trim().toLowerCase()
  if (name === 'link' && rel !== 'stylesheet' && rel !== 'icon')
    report(place, 'load', `link relation ${rel ?? '(none)'}`)
  if (name === 'iframe' && values.get('sandbox') !== '')
    report(place, 'markup', 'frame without an empty sandbox attribute')
}

/** Reads one tag the way a browser's tokenizer does; null when no complete tag starts here. */
function readTag(source: string, from: number): Tag | null {
  OPEN.lastIndex = from
  const open = OPEN.exec(source)
  if (!open) return null
  const attributes: [string, string][] = []
  let at = OPEN.lastIndex
  while (at < source.length) {
    BETWEEN.lastIndex = at
    BETWEEN.exec(source)
    at = BETWEEN.lastIndex
    if (source[at] === '>') {
      const name = (open[2] ?? '').toLowerCase()
      return { source: source.slice(from, at + 1), end: open[1] === '/', name, attributes }
    }
    ATTRIBUTE.lastIndex = at
    const found = ATTRIBUTE.exec(source)
    if (!found) break
    at = ATTRIBUTE.lastIndex
    attributes.push([(found[1] ?? '').toLowerCase(), found[2] ?? found[3] ?? found[4] ?? ''])
  }
  return null
}

function markup(source: string, place: Place): void {
  if (place.depth > MAX_DEPTH) {
    report(place, 'unreadable', 'nested too deeply')
    return
  }
  let shown = ''
  let at = /^<!doctype html>/i.exec(source)?.[0].length ?? 0
  while (at < source.length) {
    const next = source.indexOf('<', at)
    const text = decode(source.slice(at, next < 0 ? source.length : next), place)
    shown += text
    if (next < 0) break
    const tag = readTag(source, next)
    OPEN.lastIndex = next
    if (!tag && OPEN.test(source)) {
      // The rest of the source is inside this tag; reading it again from each "<" takes too long.
      report(place, 'markup', 'a tag never ends')
      break
    }
    if (!tag) {
      report(place, 'markup', `comment, declaration or loose "<": ${source.slice(next, next + 20)}`)
      at = next + 1
      continue
    }
    if (!(tag.end ? PLAIN_END : PLAIN_START).test(tag.source))
      report(place, 'markup', `tag not in the plain form: ${tag.source.slice(0, 40)}`)
    at = next + tag.source.length
    if (tag.end) continue
    element(tag, place)
    if (!TEXT_ONLY.has(tag.name)) continue
    const close = source.indexOf('<', at)
    const content = source.slice(at, close < 0 ? source.length : close)
    const closing = new RegExp(`</${tag.name}[\\t\\n\\r ]*>`, 'iy')
    closing.lastIndex = close
    if (tag.source.endsWith('/>') || close < 0 || !closing.test(source))
      report(place, 'markup', `${tag.name} is not closed right after its text`)
    if (tag.name === 'style') {
      css(content, inside(place, 'style'))
      // Inside SVG, a browser decodes references in a style element before it reads the CSS.
      const decoded = decode(content, place)
      if (decoded !== content) css(decoded, inside(place, 'style'))
    }
  }
  // Joined, so that tags in the middle of a word do not hide it.
  place.scan.readings.push({ where: `${place.where} text`, text: shown })
}

function findSecrets(scan: Scan, secrets: readonly string[]): void {
  secrets.forEach((secret, number) => {
    if (!secret) throw new Error('an empty secret would match every file')
    const found = scan.readings.find(({ text }) => {
      let reading = text
      for (let round = 0; round < 3; round++) {
        if (reading.includes(secret) || reading.replaceAll('+', ' ').includes(secret)) return true
        reading = percentBytes(reading).toString('utf8')
      }
      return false
    })
    if (found)
      scan.findings.push({ kind: 'secret', where: found.where, detail: `secret ${number + 1}` })
  })
}

/**
 * Reports what a saved file holds that could run code or load something, and which of the planted
 * secrets can be read from it. An empty list does not show that a browser stays quiet.
 */
export function scanFile(bytes: Uint8Array, secrets: readonly string[] = []): Finding[] {
  const scan: Scan = { findings: [], readings: [] }
  const place: Place = { scan, where: 'file', depth: 0 }
  const source = utf8(bytes, place)
  const prologue = PROLOGUE.exec(source.slice(0, 1024))?.[0]
  if (!prologue || Buffer.byteLength(prologue) > 1024)
    report(place, 'unreadable', 'does not start by declaring a doctype and UTF-8')
  scan.readings.push({ where: 'file bytes', text: source })
  try {
    markup(source, place)
  } catch (error) {
    // A very long or deep input can exhaust the stack; a file only partly read must not pass.
    if (!(error instanceof RangeError)) throw error
    report(place, 'unreadable', `too large to read: ${error.message}`)
  }
  findSecrets(scan, secrets)
  return scan.findings
}
