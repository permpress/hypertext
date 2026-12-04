// The writer: projects a page model onto the form in form.mjs. What does not fit is dropped and
// reported as a loss, or rewritten (a character outside the form becomes U+FFFD). It never emits what
// the checker would refuse, and the checker does not rely on that.
//
// Model:  page = { title?: string, css?: Rule[], body: Node[] }      Node = string | { tag, attrs?, kids? }
//         Rule = { selectors: string[], decls: [prop, value | {resource}][] } | { fontFace: {family, resource} }
//         An image's src is {resource: id}; `resources` maps ids to { mime, length }.
import { randomBytes } from 'node:crypto'
import {
  allowsChild,
  ATTR_CHECKS,
  ATTRIBUTES,
  CSP_META,
  CSS_PROPERTIES,
  CSS_PSEUDO,
  CSS_TYPES,
  ELEMENTS,
  FONT_TYPES,
  IMAGE_TYPES,
  PREFIX,
  placeholder,
  takesText,
  VOID,
} from './form.mjs'

const isAllowedCodePoint = (cp) =>
  cp === 9 || cp === 10 || (cp >= 0x20 && cp <= 0x7e) || (cp >= 0xa0 && cp <= 0xd7ff) ||
  (cp >= 0xe000 && cp <= 0x10ffff && !(cp >= 0xfdd0 && cp <= 0xfdef) && (cp & 0xfffe) !== 0xfffe)

const ESCAPE = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\r': '&#13;' }

/** Text of the page in the form: disallowed characters become U+FFFD, then markup characters are escaped. */
function cleanText(text, { inAttribute }) {
  let out = ''
  for (const ch of String(text)) {
    const cp = ch.codePointAt(0)
    if (ch === '\r') out += inAttribute ? ' ' : '\r'
    else if ((cp === 9 || cp === 10) && inAttribute) out += ' '
    else out += isAllowedCodePoint(cp) ? ch : '�'
  }
  return out
}
const escape = (text, { quote }) => text.replace(quote ? /[&<>"\r]/g : /[&<>\r]/g, (c) => ESCAPE[c])

const SELECTOR = new RegExp(
  `^(?:(?:[a-z][a-z0-9]*|\\*)?(?:\\.[A-Za-z][A-Za-z0-9_-]*|#[A-Za-z][A-Za-z0-9_-]*|:[a-z-]+)*)(?:[ >](?:(?:[a-z][a-z0-9]*|\\*)?(?:\\.[A-Za-z][A-Za-z0-9_-]*|#[A-Za-z][A-Za-z0-9_-]*|:[a-z-]+)*))*$`,
)
function selectorOk(selector) {
  if (!SELECTOR.test(selector) || selector === '') return false
  for (const part of selector.split(/[ >]/)) {
    const type = /^[a-z][a-z0-9]*/.exec(part)
    if (part === '' || (type && !CSS_TYPES.has(type[0]))) return false
    for (const pseudo of part.matchAll(/:([a-z-]+)/g)) if (!CSS_PSEUDO.has(pseudo[1])) return false
  }
  return true
}
const VALUE_TERM =
  /^(?:(?:rgba?|hsla?)\((?:-?[0-9.]+%?[ ,]){2,3}-?[0-9.]+%?\)|#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})|-?(?:[0-9]+|[0-9]*\.[0-9]+)(?:px|em|rem|%|pt|vh|vw|ex|ch)?|[a-z][a-z-]*|"[A-Za-z0-9 _-]{0,40}")$/
function valueOk(prop, value) {
  if (!/^[^ ,]+(?:[ ,][^ ,]+)*$/.test(value)) return false
  // Functions hold spaces and commas of their own, so terms are read left to right.
  let rest = value
  while (rest !== '') {
    const m = /^(?:(?:rgba?|hsla?)\([^)]*\)|"[^"]*"|[^ ,]+)/.exec(rest)
    if (!m || !VALUE_TERM.test(m[0])) return false
    if (m[0].startsWith('"') && prop !== 'font-family') return false
    rest = rest.slice(m[0].length)
    if (rest !== '') {
      if (!/^[ ,]/.test(rest) || rest.length === 1) return false
      rest = rest.slice(1)
    }
  }
  return true
}

export function writePage(page, resources, { nonce = randomBytes(16).toString('hex') } = {}) {
  const losses = []
  const slots = []
  const slot = (id, types, what) => {
    const resource = resources[id]
    if (!resource || !types.includes(resource.mime)) {
      losses.push(`${what}: resource ${id} missing or of a type outside the form`)
      return undefined
    }
    slots.push({ mime: resource.mime, resource: id })
    return `data:${resource.mime};base64,${placeholder(nonce, slots.length - 1)}`
  }

  // CSS first: the head comes before the body, and slots are numbered in file order.
  const rules = []
  for (const rule of page.css ?? []) {
    if (rule.fontFace) {
      const { family, resource } = rule.fontFace
      if (!/^[A-Za-z0-9 _-]{1,40}$/.test(family)) {
        losses.push('font-face: family name outside the form')
        continue
      }
      const url = slot(resource, FONT_TYPES, 'font-face')
      if (url) rules.push(`@font-face{font-family:"${family}";src:url(${url})}`)
      continue
    }
    const selectors = rule.selectors.map((s) => s.trim().replace(/\s*>\s*/g, '>').replace(/\s+/g, ' '))
    if (selectors.length === 0 || !selectors.every(selectorOk)) {
      losses.push('rule: selector outside the form')
      continue
    }
    const decls = []
    for (const [prop, raw] of rule.decls) {
      if (!CSS_PROPERTIES.has(prop)) {
        losses.push(`declaration: property ${prop} outside the form`)
      } else if (typeof raw === 'object') {
        const url = prop === 'background-image' ? slot(raw.resource, IMAGE_TYPES, 'background-image') : undefined
        if (url) decls.push(`${prop}:url(${url})`)
      } else {
        const value = String(raw).trim().replace(/\s*,\s*/g, ',').replace(/\s+/g, ' ')
        if (valueOk(prop, value)) decls.push(`${prop}:${value}`)
        else losses.push(`declaration: value of ${prop} outside the form`)
      }
    }
    if (decls.length > 0) rules.push(`${selectors.join(',')}{${decls.join(';')}}`)
  }
  const css = rules.join('')

  const intended = { n: 'body', a: [], c: [] }
  const out = []
  const names = ['body']
  function emit(node, parentNode) {
    const parent = names[names.length - 1]
    if (typeof node === 'string') {
      if (!takesText(parent)) {
        if (node.trim() !== '') losses.push(`text dropped: ${parent} takes no text`)
        return
      }
      const text = cleanText(node, { inAttribute: false })
      if (text === '') return
      const last = parentNode.c[parentNode.c.length - 1]
      // The parser drops a line feed after <pre>, so one more is written.
      if (parent === 'pre' && parentNode.c.length === 0 && text.startsWith('\n')) out.push('\n')
      out.push(escape(text, { quote: false }))
      if (typeof last === 'string') parentNode.c[parentNode.c.length - 1] = last + text
      else parentNode.c.push(text)
      return
    }
    const { tag, kids = [] } = node
    // An image without alt text gets an empty one, in the place the form puts it.
    const attrs = tag === 'img' && node.attrs?.alt === undefined ? { ...node.attrs, alt: '' } : (node.attrs ?? {})
    if (!ELEMENTS.has(tag)) return void losses.push(`element ${tag} dropped: outside the form`)
    if (!allowsChild(parent, tag, names)) return void losses.push(`element ${tag} dropped: not allowed in ${parent}`)
    const written = []
    const kept = []
    for (const name of ATTRIBUTES(tag)) {
      let value = attrs[name]
      if (value === undefined) continue
      if (name === 'src') {
        const url = typeof value === 'object' ? slot(value.resource, IMAGE_TYPES, 'img') : undefined
        if (url === undefined) continue
        value = url
        written.push(` src="${value}"`)
        kept.push(['src', value])
        continue
      }
      value = cleanText(value, { inAttribute: true })
      if (!ATTR_CHECKS[name](value)) {
        losses.push(`attribute ${name} dropped: value outside the form`)
        continue
      }
      written.push(` ${name}="${escape(value, { quote: true })}"`)
      kept.push([name, value])
    }
    if (tag === 'img' && !kept.some(([n]) => n === 'src')) return void losses.push('img dropped: no usable src')
    out.push(`<${tag}${written.join('')}>`)
    const element = { n: tag, a: kept, c: [] }
    parentNode.c.push(element)
    if (VOID.has(tag)) return
    names.push(tag)
    for (const kid of kids) emit(kid, element)
    names.pop()
    out.push(`</${tag}>`)
  }
  // Head slots must be numbered before body slots: the CSS has been processed, so write the body next.
  for (const node of page.body) emit(node, intended)

  const title = page.title === undefined ? '' : `<title>${escape(cleanText(page.title, { inAttribute: false }), { quote: false })}</title>`
  const head = `${PREFIX}${title}${css === '' ? '' : `<style>${css}</style>`}</head><body>`
  const bytes = Buffer.from(`${head}${out.join('')}</body></html>`, 'utf8')
  const manifest = { nonce, slots }
  return { bytes, manifest, losses, intended }
}

export { CSP_META }
