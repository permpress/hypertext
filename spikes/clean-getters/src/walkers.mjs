// Walker variants evaluated inside pages. Every function below is self-contained (printed with
// String() and pasted into the page), so none may refer to anything outside its own body.

/** Idiomatic code, the strawman: plain property reads, for-of, push, template strings. */
export function naiveWalk() {
  const out = []
  let budget = 200000
  const rec = (n, d) => {
    if (--budget < 0) throw new Error('budget')
    if (n.nodeType === 1) {
      const attrs = Array.from(n.attributes)
      out.push(d, 1, `${n.localName}`, n.namespaceURI === 'http://www.w3.org/1999/xhtml' ? 'html' : 'other', n.shadowRoot ? 1 : 0, attrs.length)
      for (const a of attrs) out.push(`${a.name}`, `${a.value}`)
      for (const c of n.childNodes) rec(c, d + 1)
    } else if (n.nodeType === 3) out.push(d, 3, `${n.data}`)
  }
  rec(document.documentElement, 0)
  return { tokens: out, length: out.length, flags: [] }
}

/** Reads the property descriptors of window `w` once. Never calls anything through a page object. */
export function capture(w) {
  const apply = w.Reflect.apply
  const gopd = w.Object.getOwnPropertyDescriptor
  const create = w.Object.create
  const cap = create(null)
  const g = create(null)
  const flags = create(null)
  flags.n = 0
  const toStr = w.Function.prototype.toString
  const indexOf = w.String.prototype.indexOf
  const hasOwn = w.Object.prototype.hasOwnProperty
  const NONE = []
  const NATIVE = ['[native code]']
  const isNative = (fn) => {
    if (typeof fn !== 'function') return false
    const s = apply(toStr, fn, NONE)
    return typeof s === 'string' && apply(indexOf, s, NATIVE) >= 0
  }
  const flag = (what) => { flags[flags.n++] = what }
  const take = (proto, name) => {
    const d = apply(gopd, w.Object, [proto, name])
    // Own properties only: an inherited `get` on Object.prototype must not stand in for a data property.
    const isGetter = d !== undefined && apply(hasOwn, d, ['get'])
    const fn = d === undefined ? undefined : isGetter ? d.get : apply(hasOwn, d, ['value']) ? d.value : undefined
    if (typeof fn !== 'function') flag(`missing:${name}`)
    else if (!isNative(fn)) flag(`nonnative:${name}`)
    else if (fn.name !== (isGetter ? 'get ' + name : name)) flag(`name:${name}`)
    return fn
  }
  g.firstChild = take(w.Node.prototype, 'firstChild')
  g.nextSibling = take(w.Node.prototype, 'nextSibling')
  g.nodeType = take(w.Node.prototype, 'nodeType')
  g.localName = take(w.Element.prototype, 'localName')
  g.namespaceURI = take(w.Element.prototype, 'namespaceURI')
  g.attributes = take(w.Element.prototype, 'attributes')
  g.shadowRoot = take(w.Element.prototype, 'shadowRoot')
  g.nmLength = take(w.NamedNodeMap.prototype, 'length')
  g.item = take(w.NamedNodeMap.prototype, 'item')
  g.attrName = take(w.Attr.prototype, 'name')
  g.attrValue = take(w.Attr.prototype, 'value')
  g.data = take(w.CharacterData.prototype, 'data')
  g.documentElement = take(w.Document.prototype, 'documentElement')
  // The helpers the audit itself relies on.
  if (!isNative(apply)) flag('nonnative:Reflect.apply')
  if (!isNative(gopd)) flag('nonnative:Object.getOwnPropertyDescriptor')
  if (!isNative(toStr)) flag('nonnative:Function.prototype.toString')
  cap.apply = apply
  cap.create = create
  cap.g = g
  cap.flags = flags
  return cap
}

/** One pass over the light tree with the captured functions. Runs no page code if they are native. */
export function walkWith(cap, doc, verify) {
  const { apply, create, g } = cap
  const NONE = []
  const out = create(null)
  const resume = create(null)
  const flags = create(null)
  for (let i = 0; i < cap.flags.n; i++) flags[i] = cap.flags[i]
  flags.n = cap.flags.n
  let n = 0
  let rn = 0
  let budget = 200000
  const call = (f, t) => apply(f, t, NONE)
  // With `verify`, each read happens twice; a getter that answers differently is reported.
  const read = verify
    ? (f, t) => {
        const a = apply(f, t, NONE)
        const b = apply(f, t, NONE)
        if (a !== b && flags.n < 50) flags[flags.n++] = 'unstable-read'
        return b
      }
    : call
  const root = call(g.documentElement, doc)
  let node = root
  let depth = 0
  while (node) {
    if (--budget < 0) throw new Error('budget')
    const type = read(g.nodeType, node)
    if (type === 1) {
      const ns = read(g.namespaceURI, node)
      const attrs = read(g.attributes, node)
      const len = read(g.nmLength, attrs)
      out[n++] = depth
      out[n++] = 1
      out[n++] = read(g.localName, node)
      out[n++] = ns === 'http://www.w3.org/1999/xhtml' ? 'html' : 'other'
      out[n++] = read(g.shadowRoot, node) ? 1 : 0
      out[n++] = len
      for (let i = 0; i < len; i++) {
        const a = apply(g.item, attrs, [i])
        out[n++] = read(g.attrName, a)
        out[n++] = read(g.attrValue, a)
      }
    } else if (type === 3) {
      out[n++] = depth
      out[n++] = 3
      out[n++] = read(g.data, node)
    }
    const child = read(g.firstChild, node)
    if (child) {
      resume[rn++] = node
      depth++
      node = child
      continue
    }
    for (;;) {
      if (node === root) { node = null; break }
      const s = read(g.nextSibling, node)
      if (s) { node = s; break }
      node = resume[--rn]
      depth--
    }
  }
  return { tokens: out, length: n, flags }
}

/** The saved functions called the way people write it: `getter.call(node)`. */
export function walkWithCall(cap, doc) {
  const g = cap.g
  const out = []
  let budget = 200000
  const rec = (n, d) => {
    if (--budget < 0) throw new Error('budget')
    const t = g.nodeType.call(n)
    if (t === 1) {
      const attrs = g.attributes.call(n)
      const len = g.nmLength.call(attrs)
      out.push(d, 1, g.localName.call(n), g.namespaceURI.call(n) === 'http://www.w3.org/1999/xhtml' ? 'html' : 'other', g.shadowRoot.call(n) ? 1 : 0, len)
      for (let i = 0; i < len; i++) { const a = g.item.call(attrs, i); out.push(g.attrName.call(a), g.attrValue.call(a)) }
      for (let c = g.firstChild.call(n); c; c = g.nextSibling.call(c)) rec(c, d + 1)
    } else if (t === 3) out.push(d, 3, g.data.call(n))
  }
  rec(g.documentElement.call(doc), 0)
  return { tokens: out, length: out.length, flags: [] }
}

/**
 * Option (b): a frame made by the walker, its realm used as the source of getters. `saved` holds
 * methods kept at hook time (early); without it every method is looked up in the page now (late).
 */
export function frameWalk(saved, byIndex) {
  const doc = document
  let m = saved
  if (!m) {
    const gd = Object.getOwnPropertyDescriptor
    const pick = (p, n) => { const d = gd(p, n); return Object.prototype.hasOwnProperty.call(d, 'get') ? d.get : d.value }
    m = {
      apply: Reflect.apply,
      createElement: Document.prototype.createElement,
      setAttribute: Element.prototype.setAttribute,
      appendChild: Node.prototype.appendChild,
      remove: Element.prototype.remove,
      documentElement: pick(Document.prototype, 'documentElement'),
      contentWindow: pick(HTMLIFrameElement.prototype, 'contentWindow'),
    }
  }
  const R = m.apply
  const f = R(m.createElement, doc, ['iframe'])
  R(m.setAttribute, f, ['style', 'display:none'])
  const host = R(m.documentElement, doc, [])
  R(m.appendChild, host, [f])
  let removed = false
  try {
    let w
    if (byIndex) {
      let i = 0
      while (window[i] !== undefined && i < 1000) { w = window[i]; i++ }
    } else w = R(m.contentWindow, f, [])
    if (typeof w !== 'object' || w === null || w === window) throw new Error('no-realm')
    const cap = capture(w)
    // The frame must not be part of the tree that is read.
    R(m.remove, f, [])
    removed = true
    const r = walkWith(cap, doc)
    r.realm = 'frame'
    return r
  } finally {
    if (!removed) R(m.remove, f, [])
  }
}

/** Option (c): the late walk with checks: native-code tests and a full comparison with a frame. */
export function auditedLate() {
  const cap = capture(window)
  const r = walkWith(cap, document, true)
  let other
  try { other = frameWalk(undefined, false) } catch (e) { r.flags[r.flags.n++] = 'frame-unavailable' }
  if (other) {
    for (let i = 0; i < other.flags.n; i++) r.flags[r.flags.n++] = `frame:${other.flags[i]}`
    let same = other.length === r.length
    for (let i = 0; same && i < r.length; i++) if (r.tokens[i] !== other.tokens[i]) same = false
    if (!same) r.flags[r.flags.n++] = 'differs-from-frame'
  }
  return r
}

/** Runs at document start in the early case; keeps what it needs in its own scope. */
export function earlyHook(name, doFreeze) {
  const gd = Object.getOwnPropertyDescriptor
  const pick = (p, n) => { const d = gd(p, n); return Object.prototype.hasOwnProperty.call(d, 'get') ? d.get : d.value }
  const freeze = Object.freeze
  const saved = {
    apply: Reflect.apply,
    createElement: Document.prototype.createElement,
    setAttribute: Element.prototype.setAttribute,
    appendChild: Node.prototype.appendChild,
    remove: Element.prototype.remove,
    documentElement: pick(Document.prototype, 'documentElement'),
    contentWindow: pick(HTMLIFrameElement.prototype, 'contentWindow'),
  }
  const cap = capture(window)
  const doc = document
  const api = {
    a: () => walkWith(cap, doc),
    aCall: () => walkWithCall(cap, doc),
    b: () => frameWalk(saved, false),
  }
  // Frozen, so that a page which finds the property cannot swap a method.
  Object.defineProperty(window, name, { value: doFreeze ? freeze(api) : api })
}
