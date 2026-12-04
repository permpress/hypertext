// Throwaway serializer written from todos B9a and B9b: one walk writes the skeleton string and the
// tree a correct parser must read from it. Binary data is a token inside a `data:` address.
// Not the product code; it only has to implement the rules that matter for the safety argument.

export const POLICY =
  "default-src 'none'; img-src data:; media-src data:; font-src data:; style-src 'unsafe-inline' data:; frame-src 'self' data:; base-uri 'none'; form-action 'none'"
export const POLICY_META = `<meta http-equiv="Content-Security-Policy" content="${POLICY}">`
const PREFETCH_META = '<meta http-equiv="x-dns-prefetch-control" content="off">'

export const ALLOWED_MEDIA_TYPES = new Set([
  'image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/avif',
  'audio/mpeg', 'audio/ogg', 'audio/wav', 'video/mp4', 'video/webm',
])
const DROPPED_ELEMENTS = new Set([
  'script', 'noscript', 'noembed', 'noframes', 'link', 'base', 'object', 'embed', 'applet', 'param',
  'template', 'style', 'svg', 'math', 'image', 'mglyph', 'malignmark', 'animate', 'animatemotion',
  'animatetransform', 'set', 'meta',
])
const RENAMED_TO_PRE = new Set(['plaintext', 'xmp'])
const VOID = new Set(['embed', 'area', 'br', 'col', 'hr', 'img', 'input', 'source', 'track', 'wbr'])
const TEXT_ONLY = new Set(['title', 'textarea'])
const URL_ATTRIBUTES = new Set([
  'src', 'poster', 'data', 'background', 'action', 'formaction', 'ping', 'srcset', 'imagesrcset',
  'cite', 'usemap', 'manifest', 'longdesc', 'codebase',
])
const RESOURCE_SLOTS = new Set(['img src', 'video src', 'video poster', 'audio src', 'source src'])
const IFRAME_KEPT = new Set(['id', 'class', 'title', 'name', 'width', 'height'])
const SHADOW_HOSTS = new Set([
  'article', 'aside', 'blockquote', 'body', 'div', 'footer', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'header', 'main', 'nav', 'p', 'section', 'span',
])
const NEWLINE_SWALLOWERS = new Set(['pre', 'textarea', 'listing'])
const ALLOWED_SCHEMES = new Set(['http', 'https', 'mailto', 'tel'])

export function escapeText(s) {
  return s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}
export function escapeAttribute(s) {
  return s.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}
/** Lone surrogates and NUL become U+FFFD; the tree keeps the cleaned text. */
export function clean(s) {
  let out = ''
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    if (c >= 0xd800 && c <= 0xdbff && s.charCodeAt(i + 1) >= 0xdc00 && s.charCodeAt(i + 1) <= 0xdfff) {
      out += s[i] + s[i + 1]
      i++
    } else if ((c >= 0xd800 && c <= 0xdfff) || c === 0) out += '�'
    else out += s[i]
  }
  return out
}
const writeText = (s) => escapeText(s).replaceAll('\r', '&#13;')
const writeAttr = (s) => escapeAttribute(s).replaceAll('\r', '&#13;')

/** B9a's scheme algorithm: no URL class in core. */
export function cleanScheme(address) {
  const stripped = address.replace(/[\t\n\r]/g, '').replace(/^[\u0000- ]+/, '').toLowerCase()
  const colon = stripped.indexOf(':')
  if (colon < 0) return undefined
  const scheme = stripped.slice(0, colon)
  return /^[a-z][a-z0-9+.-]*$/.test(scheme) ? scheme : undefined
}

/** B9a: `pmtoken`, then `x` until no string of the page contains it. */
export function chooseTokenPrefix(strings) {
  let prefix = 'pmtoken'
  const all = [...strings]
  while (all.some((s) => s.includes(prefix))) prefix += 'x'
  return prefix
}
/** Proposed hardening: a nonce the page cannot know, checked the same way. */
export function randomTokenPrefix(strings) {
  const all = [...strings]
  for (;;) {
    const prefix = `pm${crypto.randomUUID().replaceAll('-', '')}`
    if (!all.some((s) => s.includes(prefix))) return prefix
  }
}

/** Every attribute value, text and element name of a page model, frames included. */
export function* pageStrings(doc) {
  if (doc.lang) yield doc.lang
  if (doc.dir) yield doc.dir
  const walk = function* (node) {
    if (typeof node === 'string') return yield node
    if (node.cssUrl) return
    yield node.tag
    for (const [n, v] of node.attrs ?? []) {
      yield n
      if (typeof v === 'string') yield v
    }
    for (const k of node.kids ?? []) yield* walk(k)
    for (const k of node.shadow?.kids ?? []) yield* walk(k)
    if (node.frame) yield* pageStrings(node.frame)
  }
  for (const n of [...(doc.head ?? []), ...(doc.body ?? [])]) yield* walk(n)
  for (const [n, v] of doc.bodyAttrs ?? []) {
    yield n
    if (typeof v === 'string') yield v
  }
}

const note = (losses, code, detail) => {
  const found = losses.find((l) => l.code === code)
  if (found) found.details.push(detail)
  else losses.push({ code, details: [detail] })
}

/**
 * context: { resources: Map handle -> {mediaType, status}, tokenPrefix, nextToken(), frameDepth, uses }
 * Returns { html, tree, losses }.
 */
export function serializeFrame(doc, context, depth = 0) {
  const losses = []
  const lang = doc.lang && doc.lang.length <= 64 ? clean(doc.lang) : undefined
  const dir = doc.dir && doc.dir.length <= 4 ? clean(doc.dir) : undefined
  const htmlAttrs = []
  if (lang !== undefined) htmlAttrs.push(['lang', lang])
  if (dir !== undefined) htmlAttrs.push(['dir', dir])

  const writeNodes = (nodes, parentName) => {
    const out = { html: '', tree: [] }
    let pendingText = ''
    const flushText = () => {
      if (pendingText === '') return
      out.tree.push(pendingText)
      pendingText = ''
    }
    let first = true
    for (const node of nodes) {
      if (typeof node === 'object' && node.cssUrl) {
        // Row 11 preview: a resource inside style text, as url("data:<type>;base64,<token>").
        const record = context.resources.get(node.cssUrl)
        if (!record || record.status !== 'loaded' || !(ALLOWED_MEDIA_TYPES.has(record.mediaType) || context.relaxed?.types?.has(record.mediaType))) {
          note(losses, 'media-type-refused', String(record?.mediaType))
          continue
        }
        const token = context.nextToken()
        context.uses.push({ handle: node.cssUrl, token, mediaType: record.mediaType })
        const q = node.quote ?? '"'
        const text = `url(${q}data:${record.mediaType};base64,${token}${q})`
        out.html += text
        pendingText += text
        first = false
        continue
      }
      if (typeof node === 'string') {
        let text = clean(node)
        if (text === '') continue
        let html = parentName === 'style' ? text : writeText(text)
        if (first && text.startsWith('\n') && NEWLINE_SWALLOWERS.has(parentName)) html = `\n${html}`
        out.html += html
        pendingText += text
        first = false
        continue
      }
      const written = writeElement(node)
      if (!written) continue
      flushText()
      out.html += written.html
      out.tree.push(written.tree)
      first = false
    }
    flushText()
    return out
  }

  const writeAttributes = (node, name) => {
    let html = ''
    const attributes = []
    for (const [rawName, value] of node.attrs ?? []) {
      const attrName = rawName
      if (!/^[a-z][a-z0-9_.-]*$/.test(attrName) || /^on/i.test(attrName) || attrName.startsWith('shadowroot') || attrName === 'attributionsrc' || attrName === 'style' || attrName === 'srcdoc') {
        note(losses, 'attribute-dropped', attrName)
        continue
      }
      let text
      if (typeof value === 'object' && value !== null && 'resource' in value) {
        const record = context.resources.get(value.resource)
        if (!RESOURCE_SLOTS.has(`${name} ${attrName}`) && !context.relaxed?.slots?.has(`${name} ${attrName}`)) {
          note(losses, 'reference-dropped', attrName)
          continue
        }
        if (!record || record.status !== 'loaded') {
          note(losses, 'resource-unreadable', attrName)
          continue
        }
        if (!ALLOWED_MEDIA_TYPES.has(record.mediaType) && !context.relaxed?.types?.has(record.mediaType)) {
          note(losses, 'media-type-refused', record.mediaType)
          continue
        }
        const token = context.nextToken()
        context.uses.push({ handle: value.resource, token, mediaType: record.mediaType })
        text = `data:${record.mediaType};base64,${token}`
      } else {
        text = clean(String(value))
        if (URL_ATTRIBUTES.has(attrName)) {
          note(losses, 'reference-dropped', attrName)
          continue
        }
        if (attrName === 'href' && (name === 'a' || name === 'area')) {
          const scheme = cleanScheme(text)
          if (text.startsWith('#')) {
            if (depth > 0) text = `about:srcdoc${text}`
          } else if (!(scheme && ALLOWED_SCHEMES.has(scheme))) {
            note(losses, 'attribute-dropped', 'href')
            continue
          }
        } else if (attrName === 'href') {
          note(losses, 'attribute-dropped', 'href')
          continue
        }
      }
      html += ` ${attrName}="${writeAttr(text)}"`
      attributes.push([attrName, text])
    }
    return { html, attributes }
  }

  const writeElement = (node) => {
    const ns = node.ns ?? 'html'
    if (ns !== 'html') {
      note(losses, 'foreign-content-dropped', node.tag)
      return undefined
    }
    let name = node.tag
    if (!/^[a-z][a-z0-9-]*$/.test(name)) {
      note(losses, 'element-dropped', name)
      return undefined
    }
    if (RENAMED_TO_PRE.has(name)) name = 'pre'
    if (DROPPED_ELEMENTS.has(name) && !context.relaxed?.elements?.has(name)) {
      note(losses, 'element-dropped', name)
      return undefined
    }
    const { html: attrHtml, attributes } = name === 'iframe' && !context.relaxed?.slots?.has('iframe src') ? { html: '', attributes: [] } : writeAttributes(node, name)
    const treeEl = { namespace: 'html', name, attributes, children: [] }
    let html = `<${name}${attrHtml}`

    if (name === 'iframe' && !context.relaxed?.slots?.has('iframe src')) {
      // B9b: sandboxed srcdoc frame. Kept attributes only.
      const kept = []
      let keptHtml = ''
      for (const [n, v] of node.attrs ?? []) {
        if (IFRAME_KEPT.has(n) && typeof v === 'string') {
          const t = clean(v)
          kept.push([n, t])
          keptHtml += ` ${n}="${writeAttr(t)}"`
        }
      }
      let child = node.frame
      if (!child || depth + 1 > context.frameDepth) {
        if (child) note(losses, 'frame-unreadable', `depth ${depth + 1}`)
        else note(losses, 'frame-unreadable', 'no child')
        child = { head: [], body: [] }
        if (depth + 1 > context.frameDepth) {
          // The empty scaffold is written without recursing further.
        }
      }
      const inner = depth + 1 > context.frameDepth ? emptyFrame(context) : serializeFrame(child, context, depth + 1)
      for (const l of inner.losses) for (const d of l.details) note(losses, l.code, d)
      treeEl.attributes = [...kept, ['sandbox', ''], ['srcdoc', inner.html]]
      treeEl.srcdoc = inner.tree
      html = `<iframe${keptHtml} sandbox="" srcdoc="${writeAttr(inner.html)}"></iframe>`
      return { html, tree: treeEl }
    }

    html += '>'
    if (VOID.has(name)) return { html, tree: treeEl }

    const kids = node.kids ?? []
    const textOnly = TEXT_ONLY.has(name)
    const usable = textOnly ? kids.filter((k) => typeof k === 'string') : kids
    if (textOnly && usable.length !== kids.length) note(losses, 'invalid-nesting-dropped', name)
    if (node.shadow) {
      if (SHADOW_HOSTS.has(name) || name.includes('-')) {
        const shadow = writeNodes(node.shadow.kids ?? [], 'template')
        html += `<template shadowrootmode="open">${shadow.html}</template>`
        treeEl.children.push({
          namespace: 'html', name: 'template', attributes: [['shadowrootmode', 'open']], children: [], content: shadow.tree,
        })
      } else {
        note(losses, 'element-dropped', `shadow on ${name}`)
      }
    }
    const body = writeNodes(usable, name)
    html += `${body.html}</${name}>`
    treeEl.children.push(...body.tree)
    return { html, tree: treeEl }
  }

  const head = writeNodes(doc.head ?? [], 'head')
  const bodyAttrs = writeAttributes({ attrs: doc.bodyAttrs ?? [] }, 'body')
  const body = writeNodes(doc.body ?? [], 'body')

  const metaTree = (name, attrs) => ({ namespace: 'html', name, attributes: attrs, children: [] })
  const headTree = [
    metaTree('meta', [['charset', 'utf-8']]),
    metaTree('meta', [['http-equiv', 'Content-Security-Policy'], ['content', POLICY]]),
    metaTree('meta', [['http-equiv', 'x-dns-prefetch-control'], ['content', 'off']]),
    ...head.tree,
  ]
  const htmlAttrHtml = htmlAttrs.map(([n, v]) => ` ${n}="${writeAttr(v)}"`).join('')
  const html =
    `<!doctype html><html${htmlAttrHtml}><head><meta charset="utf-8">${POLICY_META}${PREFETCH_META}${head.html}` +
    `</head><body${bodyAttrs.html}>${body.html}</body></html>`
  const tree = {
    doctypeName: 'html',
    compatMode: 'standards',
    extra: [],
    root: {
      namespace: 'html', name: 'html', attributes: htmlAttrs,
      children: [
        { namespace: 'html', name: 'head', attributes: [], children: headTree },
        { namespace: 'html', name: 'body', attributes: bodyAttrs.attributes, children: body.tree },
      ],
    },
  }
  return { html, tree, losses }
}

function emptyFrame(context) {
  return serializeFrame({ head: [], body: [] }, { ...context, frameDepth: Infinity }, 0)
}

/** One serialization of a whole page model, the way pack does steps 3 and 4. */
export function serializePage(doc, resources, { prefixMode = 'b9a', frameDepth = 8, relaxed } = {}) {
  const tokenPrefix = (prefixMode === 'random' ? randomTokenPrefix : chooseTokenPrefix)(pageStrings(doc))
  let counter = 0
  const context = {
    resources,
    tokenPrefix,
    frameDepth,
    relaxed,
    uses: [],
    nextToken: () => `${tokenPrefix}${(counter++).toString(36).padStart(8, '0')}`,
  }
  const out = serializeFrame(doc, context, 0)
  return { ...out, uses: context.uses, tokenPrefix }
}
