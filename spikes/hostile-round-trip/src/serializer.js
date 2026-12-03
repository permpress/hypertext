// v2: tightened rules. Builds the intended tree (model) beside the string so a re-parse can be compared with it.
;(() => {
  const E2 = (globalThis.E2 ??= {})
  const HTML_NAME = /^[a-z][a-z0-9]*(?:-[a-z0-9._-]*)?$/
  const SVG = new Set('svg a altGlyph circle clipPath defs desc ellipse feBlend feColorMatrix feComponentTransfer feComposite feConvolveMatrix feDiffuseLighting feDisplacementMap feDistantLight feDropShadow feFlood feFuncA feFuncB feFuncG feFuncR feGaussianBlur feImage feMerge feMergeNode feMorphology feOffset fePointLight feSpecularLighting feSpotLight feTile feTurbulence filter foreignObject g image line linearGradient marker mask metadata path pattern polygon polyline radialGradient rect stop style switch symbol text textPath title tspan use view'.split(' '))
  const MATH = new Set('math annotation annotation-xml maction menclose merror mfenced mfrac mglyph malignmark mi mmultiscripts mn mo mover mpadded mphantom mprescripts mroot mrow ms mspace msqrt mstyle msub msubsup msup mtable mtd mtext mtr munder munderover none semantics'.split(' '))
  const DROP_HTML = new Set('script noscript noembed noframes object embed applet base link frame frameset portal fencedframe webview image svg math mglyph malignmark'.split(' '))
  const RENAME_HTML = { plaintext: 'pre', xmp: 'pre' }
  const VOID = new Set('area base basefont bgsound br col embed frame hr img input keygen link meta param source track wbr'.split(' '))
  const DROP_ATTR = new Set('srcset sizes imagesrcset imagesizes integrity nonce ping srcdoc action formaction manifest http-equiv autofocus shadowrootmode shadowrootdelegatesfocus shadowrootclonable shadowrootserializable shadowrootreferencetarget shadowrootcustomelementregistry'.split(' '))
  const RESOURCE = new Set('src href poster data background lowsrc dynsrc longdesc codebase archive classid profile usemap'.split(' '))
  const XLINK = new Set('actuate arcrole href role show title type'.split(' '))
  const clean = (s) => s.replace(/\0/g, '�').toWellFormed()
  const text = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\r/g, '&#13;')
  const attr = (s) => text(s).replace(/"/g, '&quot;')
  // No "<" may start a tag or end tag, whatever context a parser puts the style element in.
  const rawStyle = (css) => E2.scanCss(css).css.replace(/<(?=[A-Za-z!/?])/g, '\\3c ')
  const sortAttrs = (l) => l.sort((p, q) => (p[0] < q[0] ? -1 : 1))

  // Can the parser create (ns, name) as a child of this parent at all?
  function allowedChild(p, ns, n) {
    const htmlMode = ns === 'html' || (ns === 'svg' && n === 'svg') || (ns === 'math' && n === 'math')
    if (!p || p.ns === 'html') return htmlMode
    if (p.ns === 'svg') return ['foreignObject', 'desc', 'title'].includes(p.n) ? htmlMode : ns === 'svg'
    if (['mi', 'mo', 'mn', 'ms', 'mtext'].includes(p.n)) return htmlMode || (ns === 'math' && (n === 'mglyph' || n === 'malignmark'))
    if (p.n === 'annotation-xml' && /^(text\/html|application\/xhtml\+xml)$/i.test(p.encoding ?? '')) return htmlMode
    return ns === 'math' || (p.n === 'annotation-xml' && ns === 'svg' && n === 'svg')
  }

  E2.styleText = rawStyle

  E2.serialize = (doc, opts = {}, depth = 0) => {
    const D = E2.D, losses = [], lose = (code, detail) => void losses.push(`${code}:${detail}`)
    const base = D.base(doc)
    const csp = opts.csp !== false

    function attributes(el, ns, n) {
      const out = new Map()
      for (const a of D.attrs(el)) {
        const uri = a.namespaceURI, local = a.localName
        let name, key
        if (!uri) {
          name = key = a.name
          const ok = ns === 'html' ? /^[a-z_][a-z0-9_.:-]*$/ : /^[A-Za-z_][A-Za-z0-9_.-]*$/
          if (!ok.test(name)) { lose('attr-name', name); continue }
        } else {
          const p = E2.ATTR_NS[uri]
          if (ns === 'html' || !((p === 'xlink' && XLINK.has(local)) || (p === 'xml' && (local === 'lang' || local === 'space')))) { lose('attr-namespace', a.name); continue }
          name = `${p}:${local}`; key = `{${p}}${local}`
        }
        const l = local.toLowerCase().replace(/^.*:/, '')
        if (l.startsWith('on') || name.toLowerCase().startsWith('on') || DROP_ATTR.has(l)) { lose('attr-dropped', name); continue }
        if (n === 'iframe' && (l === 'src' || l === 'sandbox' || l === 'allow')) continue
        if (n === 'meta' && (l === 'charset')) continue
        let v = clean(a.value)
        const nav = l === 'cite' || (l === 'href' && (n === 'a' || n === 'area' || ns === 'math'))
        if (nav) {
          if (!v.startsWith('#') && v !== '') {
            try { const u = new URL(v, base); if (!['http:', 'https:', 'mailto:', 'tel:'].includes(u.protocol)) throw 0; v = u.href } catch { lose('url-dropped', name); continue }
          }
        } else if (RESOURCE.has(l)) {
          if (!E2.safeResource(v)) { lose('resource-dropped', name); continue }
        } else if (l === 'style' || (ns !== 'html' && /url|\\|image/i.test(v))) {
          const r = E2.scanCss(v); if (r.found.length) { v = r.css; lose('css-neutralised', name) }
        }
        if (!out.has(key)) out.set(key, [name, v])
      }
      return out
    }

    function element(el, parent) {
      const uri = D.ns(el), ns = E2.NS[uri]
      let n = D.name(el)
      if (!ns) return lose('namespace', uri)
      if (ns === 'html') {
        n = RENAME_HTML[n] ?? n
        if (!HTML_NAME.test(n) || DROP_HTML.has(n)) return lose('element-dropped', n)
        if (n === 'meta' && [...D.attrs(el)].some((a) => a.name === 'http-equiv' || a.name === 'charset')) return lose('element-dropped', 'meta')
      } else if (!(ns === 'svg' ? SVG : MATH).has(n)) return lose('element-dropped', `${ns}:${n}`)
      if (!allowedChild(parent, ns, n)) return lose('namespace-context', `${ns}:${n}`)

      const attrs = attributes(el, ns, n)
      if (ns === 'html' && n === 'iframe') {
        attrs.set('sandbox', ['sandbox', ''])
        const inner = opts.frameDoc?.(el) ?? el.contentDocument
        if (inner && D.root(inner) && depth < 4) {
          const r = E2.serialize(inner, opts, depth + 1)
          if (r.error) lose('frame', r.error)
          else { attrs.set('srcdoc', ['srcdoc', r.html]); losses.push(...r.losses); frames.push({ html: r.html, model: r.model }, ...r.frames) }
        } else lose('frame', 'unreadable-or-too-deep')
      }
      const m = { t: 'el', ns, n, a: sortAttrs([...attrs].map(([k, [, v]]) => [k, v])), c: [] }
      let html = '<' + n + [...attrs.values()].map(([k, v]) => ` ${k}="${attr(v)}"`).join('') + '>'
      if (ns === 'html' && VOID.has(n)) { if (D.kids(el).length) lose('void-children', n); return { html, m } }
      const me = { ns, n, encoding: attrs.get('encoding')?.[1] }

      const shadow = D.shadow(el)
      if (shadow && ns === 'html' && E2.canHost(n)) {
        const r = children(shadow, { ns: 'html', n: 'template' }, sheets(shadow.adoptedStyleSheets))
        m.s = r.m; m.sm = 'open'; html += `<template shadowrootmode="open">${r.html}</template>`
      }
      if (ns === 'html' && n === 'template') {
        if (D.kids(el).length) lose('template-light-children', n)
        const r = children(D.content(el), me); m.tc = r.m; html += r.html
      } else if (n === 'style') {
        const css = rawStyle([...D.kids(el)].filter((k) => D.type(k) === 3 || D.type(k) === 4).map(D.data).join(''))
        if (css) m.c = [{ t: 'text', v: css }]
        html += ns === 'html' ? css : text(css)
      } else if (!(ns === 'html' && n === 'iframe')) {
        const textOnly = ns === 'html' && (n === 'textarea' || n === 'title')
        const extra = ns === 'html' && n === 'body' ? sheets(doc.adoptedStyleSheets) : null
        const r = children(el, me, extra, textOnly); m.c = r.m
        if (ns === 'html' && /^(pre|textarea|listing)$/.test(n) && m.c[0]?.v?.startsWith('\n')) html += '\n'
        html += r.html
      }
      return { html: html + `</${n}>`, m }
    }

    function sheets(list) {
      const css = [...(list ?? [])].map((s) => [...s.cssRules].map((r) => r.cssText).join('\n')).join('\n')
      if (!css) return null
      const v = rawStyle(css)
      return { html: `<style>${v}</style>`, m: { t: 'el', ns: 'html', n: 'style', a: [], c: [{ t: 'text', v }] } }
    }

    function children(node, parent, extra, textOnly) {
      let html = ''; const m = []
      for (const k of D.kids(node)) {
        const t = D.type(k)
        if (t === 3 || t === 4) { const v = clean(D.data(k)); html += text(v); m.push({ t: 'text', v }) }
        else if (t === 1 && !textOnly) { const r = element(k, parent); if (r) { html += r.html; m.push(r.m) } }
        else lose('node-dropped', t)
      }
      if (extra) { html += extra.html; m.push(extra.m) }
      return { html, m: E2.mergeText(m) }
    }

    const frames = []
    const root = D.root(doc)
    if (!root || D.ns(root) !== 'http://www.w3.org/1999/xhtml' || D.name(root) !== 'html') return { error: 'root-is-not-html', losses }
    const r = element(root, null)
    // The parser always makes head and body; make the string and the model agree, then add charset and policy first.
    const kids = r.m.c, isEl = (k, n) => k.t === 'el' && k.ns === 'html' && k.n === n
    const el = (n, a = []) => ({ t: 'el', ns: 'html', n, a, c: [] })
    let html = r.html
    const open = html.indexOf('>', 0) // end of <html ...>; attribute values escape ">"
    if (!kids.some((k) => isEl(k, 'head'))) { kids.unshift(el('head')); html = html.slice(0, open + 1) + '<head></head>' + html.slice(open + 1) }
    if (!kids.some((k) => isEl(k, 'body') || isEl(k, 'frameset'))) { kids.push(el('body')); html = html.replace(/<\/html>$/, '<body></body></html>') }
    const metas = [el('meta', [['charset', 'utf-8']])]
    let tags = '<meta charset="utf-8">'
    if (csp) { metas.push(el('meta', [['content', E2.CSP], ['http-equiv', 'Content-Security-Policy']])); tags += `<meta http-equiv="Content-Security-Policy" content="${E2.CSP}">` }
    const head = kids.find((k) => isEl(k, 'head'))
    head.c.unshift(...metas)
    const at = /^<html[^>]*>(?:[^<]*)<head[^>]*>/.exec(html)
    if (!at) return { error: 'head-is-not-first', losses }
    html = html.slice(0, at[0].length) + tags + html.slice(at[0].length)
    const doctype = doc.compatMode === 'BackCompat' ? '' : '<!DOCTYPE html>'
    return { html: doctype + html, model: [r.m], losses, frames }
  }
})()
