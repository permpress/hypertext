// The in-page reader. It is one string, run in the page after load. Sheet reads go through getters saved
// at install time and indexed loops (no for...of, no spread), as the walker will.
export const READER = String.raw`(() => {
  const call = Reflect.apply
  const lookup = (proto, name) => {
    for (let p = proto; p; p = Object.getPrototypeOf(p)) {
      const d = Object.getOwnPropertyDescriptor(p, name)
      if (d) return d.get
    }
  }
  const sheetsOf = { doc: lookup(Document.prototype, 'styleSheets'), shadow: lookup(ShadowRoot.prototype, 'styleSheets') }
  const adoptedOf = { doc: lookup(Document.prototype, 'adoptedStyleSheets'), shadow: lookup(ShadowRoot.prototype, 'adoptedStyleSheets') }
  const cssRules = lookup(CSSStyleSheet.prototype, 'cssRules')
  const sheetHref = lookup(CSSStyleSheet.prototype, 'href')
  const sheetOwner = lookup(CSSStyleSheet.prototype, 'ownerNode')
  const sheetMedia = lookup(CSSStyleSheet.prototype, 'media')
  const sheetDisabled = lookup(CSSStyleSheet.prototype, 'disabled')
  const mediaText = lookup(MediaList.prototype, 'mediaText')
  const ruleText = lookup(CSSRule.prototype, 'cssText')
  const ruleType = lookup(CSSRule.prototype, 'type')
  const importSheet = lookup(CSSImportRule.prototype, 'styleSheet')
  const importMedia = lookup(CSSImportRule.prototype, 'media')
  const importHref = lookup(CSSImportRule.prototype, 'href')
  const importLayer = lookup(CSSImportRule.prototype, 'layerName')
  const importSupports = lookup(CSSImportRule.prototype, 'supportsText')
  const listLength = lookup(CSSRuleList.prototype, 'length')
  const textContent = lookup(Node.prototype, 'textContent')
  const nodeName = lookup(Element.prototype, 'localName')
  const nodeBase = lookup(Node.prototype, 'baseURI')
  const mt = (ml) => { if (ml == null) return ''; try { return call(mediaText, ml, []) } catch (e) { return ml.mediaText } }
  const norm = (t) => t.replace(/url\((?:"[^"]*"|'[^']*'|[^)]*)\)/g, 'url()')
  const IMPORT = 3

  function ruleList(rules) {
    const out = []
    const n = call(listLength, rules, [])
    for (let i = 0; i < n; i++) out.push(rules[i])
    return out
  }

  async function readSheet(sheet, ctx, out) {
    const rec = { root: ctx.root, kind: ctx.kind, href: call(sheetHref, sheet, []), base: undefined, media: mt(call(sheetMedia, sheet, [])), disabled: call(sheetDisabled, sheet, []) }
    if (ctx.extra) Object.assign(rec, ctx.extra)
    const owner = call(sheetOwner, sheet, [])
    if (owner && owner.localName === 'link' && /\balternate\b/i.test(owner.rel || '')) rec.alternate = true
    rec.base = rec.href || ctx.docBase
    rec.index = out.length
    out.push(rec)
    // CSSOM reading: the text of every rule but the imports, and the imports' own sheets
    const imports = []
    try {
      const rules = ruleList(call(cssRules, sheet, []))
      const texts = []
      const live = []
      for (let i = 0; i < rules.length; i++) {
        if (call(ruleType, rules[i], []) === IMPORT) { imports.push(rules[i]); continue }
        const t = call(ruleText, rules[i], [])
        texts.push(t)
        live.push(norm(t))
      }
      rec.cssom = texts.join('\n')
      rec.ruleCount = texts.length
      rec.live = live
    } catch (e) { rec.cssomError = e.name }
    // Served text: the owner's text for a style element, a refetch for an address, nothing for adopted sheets
    try {
      if (owner && call(nodeName, owner, []) === 'style') rec.served = call(textContent, owner, [])
      else if (rec.href) rec.served = await (await fetch(rec.href, { cache: 'no-store' })).text()
      else rec.servedError = 'none'
    } catch (e) { rec.servedError = e.name }
    if (rec.served !== undefined && rec.live) {
      const p = new CSSStyleSheet()
      p.replaceSync(rec.served)
      const parsed = ruleList(call(cssRules, p, []))
      const list = []
      for (let i = 0; i < parsed.length; i++) list.push(norm(call(ruleText, parsed[i], [])))
      rec.match = JSON.stringify(list) === JSON.stringify(rec.live)
      rec.servedRules = list.length
    }
    // Imports: their sheets come before the rest of the importer
    for (let i = 0; i < imports.length; i++) {
      const rule = imports[i]
      const child = call(importSheet, rule, [])
      const extra = { importHref: call(importHref, rule, []), importMedia: mt(call(importMedia, rule, [])) }
      try { extra.layer = call(importLayer, rule, []) } catch (e) { extra.layer = 'unsupported' }
      try { extra.supports = call(importSupports, rule, []) } catch (e) { extra.supports = 'unsupported' }
      extra.cssTextOfRule = call(ruleText, rule, [])
      if (!child) { out.push({ root: ctx.root, kind: 'import', base: ctx.docBase, href: extra.importHref, loadFailed: true, ...extra, index: out.length }); continue }
      await readSheet(child, { root: ctx.root, kind: 'import', docBase: ctx.docBase, extra }, out)
    }
    // Move the importer after its imports for the output order
    if (imports.length) { out.splice(out.indexOf(rec), 1); out.push(rec) }
    return rec
  }

  const VOID = { area: 1, base: 1, br: 1, col: 1, embed: 1, hr: 1, img: 1, input: 1, meta: 1, source: 1, track: 1, wbr: 1 }
  const escText = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  const escAttr = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;')

  async function capture(computed) {
    const roots = []
    const sheets = []
    const unreadableFrames = []
    let counter = 0
    const placeholder = (id) => (computed ? '' : '@@PM:' + id + '@@')
    function computedStyle(el) {
      const cs = getComputedStyle(el)
      let s = ''
      for (let i = 0; i < cs.length; i++) { const n = cs.item(i); s += n + ':' + cs.getPropertyValue(n) + ';' }
      return s
    }
    async function serializeNode(node) {
      if (node.nodeType === 3) return escText(node.data)
      if (node.nodeType !== 1) return ''
      const name = node.localName
      if (name === 'script' || name === 'link' || name === 'style' || name === 'template' || name === 'noscript') return ''
      let attrs = ''
      for (let i = 0; i < node.attributes.length; i++) {
        const a = node.attributes[i]
        if (name === 'iframe' && (a.name === 'src' || a.name === 'srcdoc')) continue
        if (computed && a.name === 'style') continue
        attrs += ' ' + a.name + '="' + escAttr(a.value) + '"'
      }
      if (computed) attrs += ' style="' + escAttr(computedStyle(node)) + '"'
      let inner = ''
      if (node.shadowRoot) {
        const id = 's' + ++counter
        roots.push({ id, kind: 'shadow', root: node.shadowRoot, depth: curDepth })
        let kids = ''
        for (let c = node.shadowRoot.firstChild; c; c = c.nextSibling) kids += await serializeNode(c)
        inner += '<template shadowrootmode="open">' + placeholder(id) + kids + '</template>'
      }
      if (name === 'iframe') {
        let doc
        try { doc = node.contentDocument } catch (e) {}
        if (doc) {
          const id = 'f' + ++counter
          curDepth++
          const html = await serializeDocument(doc, id)
          curDepth--
          return '<iframe' + attrs + ' srcdoc="' + escAttr(html) + '"></iframe>'
        }
        unreadableFrames.push(node.getAttribute('src'))
        return '<iframe' + attrs + '></iframe>'
      }
      if (VOID[name]) return '<' + name + attrs + '>'
      for (let c = node.firstChild; c; c = c.nextSibling) inner += await serializeNode(c)
      if (name === 'head') inner = placeholder(rootIdOfHead) + inner
      return '<' + name + attrs + '>' + inner + '</' + name + '>'
    }
    let rootIdOfHead = 'doc'
    let curDepth = 0
    async function serializeDocument(doc, id) {
      roots.push({ id, kind: id === 'doc' ? 'doc' : 'frame', root: doc, depth: curDepth })
      const saved = rootIdOfHead
      rootIdOfHead = id
      const html = '<!doctype html>' + (await serializeNode(doc.documentElement))
      rootIdOfHead = saved
      return html
    }
    const skeleton = await serializeDocument(document, 'doc')
    if (!computed) {
      for (let r = 0; r < roots.length; r++) {
        const { id, kind, root } = roots[r]
        const isDoc = kind !== 'shadow'
        const which = isDoc ? 'doc' : 'shadow'
        const docBase = isDoc ? root.baseURI : root.host.baseURI
        const ownerSheets = call(sheetsOf[which], root, [])
        const adopted = call(adoptedOf[which], root, [])
        for (let i = 0; i < ownerSheets.length; i++) await readSheet(ownerSheets[i], { root: id, kind: 'owned', docBase }, sheets)
        for (let i = 0; i < adopted.length; i++) await readSheet(adopted[i], { root: id, kind: 'adopted', docBase }, sheets)
      }
    }
    return { skeleton, sheets, unreadableFrames, roots: roots.map((r) => ({ id: r.id, depth: r.depth })) }
  }
  return { capture }
})()`
