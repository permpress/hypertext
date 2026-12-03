// Normalised tree format, shared verification rules and tree comparison.
// A node is { t:'text', v } | { t:'comment' } | { t:'el', ns, n, a:[[name,value]], c:[], s?:[], sm?, tc?:[] }.
;(() => {
  const E2 = (globalThis.E2 ??= {})
  E2.NS = { 'http://www.w3.org/1999/xhtml': 'html', 'http://www.w3.org/2000/svg': 'svg', 'http://www.w3.org/1998/Math/MathML': 'math' }
  E2.ATTR_NS = { 'http://www.w3.org/1999/xlink': 'xlink', 'http://www.w3.org/XML/1998/namespace': 'xml', 'http://www.w3.org/2000/xmlns/': 'xmlns' }
  E2.CSP = "default-src 'none'; img-src data:; media-src data:; font-src data:; style-src 'unsafe-inline' data:; frame-src 'self' data:; base-uri 'none'; form-action 'none'"
  E2.SHADOW_HOSTS = new Set('article aside blockquote body div footer h1 h2 h3 h4 h5 h6 header main nav p section span'.split(' '))
  const RESERVED = new Set('annotation-xml color-profile font-face font-face-src font-face-uri font-face-format font-face-name missing-glyph'.split(' '))
  E2.canHost = (n) => E2.SHADOW_HOSTS.has(n) || (/^[a-z][^A-Z]*-[^A-Z]*$/.test(n) && !RESERVED.has(n))

  // Parsers that do not attach declarative shadow roots leave the template in place; move it as a browser would.
  E2.applyShadow = (node) => {
    if (node.t !== 'el') return node
    for (const k of ['c', 'tc', 's']) node[k]?.forEach(E2.applyShadow)
    if (node.ns === 'html' && E2.canHost(node.n) && !node.s) {
      const i = node.c.findIndex((k) => k.t === 'el' && k.ns === 'html' && k.n === 'template' &&
        k.a.some(([n, v]) => n === 'shadowrootmode' && /^(open|closed)$/i.test(v)))
      if (i >= 0) {
        const [t] = node.c.splice(i, 1)
        node.sm = t.a.find(([n]) => n === 'shadowrootmode')[1].toLowerCase()
        node.s = t.tc ?? t.s ?? []
        node.c = E2.mergeText(node.c)
      }
    }
    return node
  }
  E2.mergeText = (list) => {
    const out = []
    for (const k of list) {
      if (k.t === 'text') { if (!k.v) continue; if (out.at(-1)?.t === 'text') { out.at(-1).v += k.v; continue } }
      out.push(k)
    }
    return out
  }

  const BANNED = {
    html: new Set('script noscript noembed noframes plaintext xmp object embed applet base link frame frameset portal fencedframe webview'.split(' ')),
    svg: new Set('script handler animate set animatemotion animatetransform animatecolor discard'.split(' ')),
    math: new Set(['script']),
  }
  const NAV_SCHEME = /^(?:https?:|mailto:|tel:|#)/i
  const RESOURCE_ATTR = new Set('src href poster data background lowsrc dynsrc longdesc codebase archive classid profile usemap manifest'.split(' '))
  const NEVER = new Set('srcset imagesrcset ping action formaction'.split(' '))
  const squash = (v) => v.replace(/[\u0000- ]/g, '').toLowerCase()

  // parse: (html) -> normalised root list; used again for each srcdoc
  E2.violations = (nodes, parse, depth = 0, out = []) => {
    for (const node of nodes) {
      if (node.t !== 'el') continue
      const { ns, n } = node, lname = n.toLowerCase(), plain = n.slice(n.indexOf(':') + 1).toLowerCase()
      const bad = (why) => out.push(`${why} <${ns}:${n}>`)
      if (!BANNED[ns]) bad('unknown-namespace')
      else if (BANNED[ns].has(lname) || BANNED[ns].has(plain)) bad('banned-element')
      const attrs = new Map(node.a)
      if (ns === 'html' && lname === 'meta' && attrs.has('http-equiv') &&
          !(attrs.get('http-equiv').toLowerCase() === 'content-security-policy' && attrs.get('content') === E2.CSP)) bad('meta-http-equiv')
      for (const [name, value] of node.a) {
        const local = name.replace(/^\{\w+\}/, '').replace(/^.*:/, '').toLowerCase()
        const full = name.replace(/^\{\w+\}/, '').toLowerCase()
        if (full.startsWith('on') || local.startsWith('on')) bad(`handler ${name}`)
        if (NEVER.has(local)) bad(`never-attr ${name}`)
        const nav = local === 'href' && (lname === 'a' || lname === 'area' || ns === 'math')
        const urlish = nav || RESOURCE_ATTR.has(local) || local === 'cite' || local === 'action' || local === 'formaction'
        if (urlish && /^(?:javascript|vbscript|data:text\/html|data:application\/xhtml)/.test(squash(value))) bad(`script-url ${name}`)
        if (nav || local === 'cite') { if (value !== '' && !NAV_SCHEME.test(value)) bad(`nav-url ${name}=${value.slice(0, 40)}`) }
        else if (RESOURCE_ATTR.has(local) && !E2.safeResource(value)) bad(`resource ${name}=${value.slice(0, 60)}`)
        if (local === 'style' || (ns !== 'html' && /url|\\|image/i.test(value))) for (const f of E2.scanCss(value).found) bad(`${f} in ${name}`)
      }
      if (lname === 'style') for (const f of E2.scanCss(node.c.filter((k) => k.t === 'text').map((k) => k.v).join('')).found) bad(f)
      if (lname === 'iframe') {
        if (ns === 'html' && attrs.get('sandbox') !== '') bad('iframe-sandbox')
        if (attrs.has('allow')) bad('iframe-allow')
      }
      if (attrs.has('srcdoc')) {
        if (!(ns === 'html' && n === 'iframe')) bad('stray-srcdoc')
        if (depth > 8) bad('srcdoc-depth')
        else for (const p of parse) E2.violations(p(attrs.get('srcdoc')), parse, depth + 1, out)
      }
      for (const k of ['c', 'tc', 's']) if (node[k]) E2.violations(node[k], parse, depth, out)
    }
    return out
  }

  E2.diff = (a, b, path = '') => {
    if (a.length !== b.length) return `${path}: ${a.length} children expected, ${b.length} found [${a.map(label)}] vs [${b.map(label)}]`.slice(0, 300)
    for (let i = 0; i < a.length; i++) {
      const x = a[i], y = b[i], p = `${path}/${label(x)}`
      if (x.t !== y.t) return `${p}: ${label(x)} became ${label(y)}`
      if (x.t === 'text') { if (x.v !== y.v) return `${p}: text ${JSON.stringify(x.v.slice(0, 40))} became ${JSON.stringify(y.v.slice(0, 40))}` }
      if (x.t !== 'el') continue
      if (x.ns !== y.ns || x.n !== y.n) return `${p}: became ${y.ns}:${y.n}`
      if (JSON.stringify(x.a) !== JSON.stringify(y.a)) return `${p}: attributes ${JSON.stringify(x.a).slice(0, 80)} became ${JSON.stringify(y.a).slice(0, 80)}`
      if (x.sm !== y.sm || !!x.tc !== !!y.tc) return `${p}: shadow or template content differs`
      for (const k of ['c', 'tc', 's']) { const d = (x[k] || y[k]) && E2.diff(x[k] ?? [], y[k] ?? [], p + (k === 'c' ? '' : '#' + k)); if (d) return d }
    }
    return null
  }
  const label = (n) => (n.t === 'el' ? `${n.ns === 'html' ? '' : n.ns + ':'}${n.n}` : n.t)
})()
