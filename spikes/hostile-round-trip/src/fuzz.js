// Seeded generator of live DOM trees (built in inert documents) and of hostile markup strings.
;(() => {
  const E2 = (globalThis.E2 ??= {})
  const H = 'http://www.w3.org/1999/xhtml', S = 'http://www.w3.org/2000/svg', M = 'http://www.w3.org/1998/Math/MathML', X = 'http://www.w3.org/1999/xlink'
  E2.rng = (seed) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
  const words = (s) => s.split(' ')
  const NAMES = {
    [H]: words('div p a span table tbody tr td caption colgroup col form ul li dl dt dd h1 h2 button select option optgroup template style textarea title pre listing noscript script xmp iframe noembed noframes plaintext img image svg math body head html frameset frame meta base link object embed br hr input nobr b i font marquee ruby rt details summary dialog video source selectedcontent search menu x-y a:b mglyph'),
    [S]: words('svg g a style script foreignObject desc title use image set animate p img font circle textPath table br template iframe'),
    [M]: words('math mi mo mn ms mtext mglyph malignmark annotation-xml mrow style script semantics maction img p div table template'),
  }
  const MILD = { [H]: words('div span section article b i em ul pre textarea style template img a video'), [S]: words('svg g style a image circle foreignObject desc title use'), [M]: words('math mi mrow mtext semantics annotation-xml') }
  const ATTRS = words('onload onerror onclick ONCLICK onMouseOver href src style srcdoc shadowrootmode action formaction encoding color id name http-equiv content poster background srcset title data-x is class xlink:href fill filter rel type ping a"b x<y /z = viewBox viewbox definitionurl attributeName values to')
  const text = (U) => ['x', ' ', '\n', '\n\nq', '\r\n', '\r', '\0', '\ud800', '&amp;', '&lt', '"', "'", '`', '<', '>', '</style>', '</STYLE ', '</textarea>', '</title>', '</noscript>', '</template>', '</iframe>', '</xmp>', '</script>', '</svg>', '</math>', '</p>', '<!--', '-->', '--!>', '<![CDATA[', ']]>',
    `<img src=${U} onerror=console.log('E2PWN')>`, "<script>console.log('E2PWN')</script>", '<svg><style>', '<math><mtext>', '<table>', '\\', '/*', '*/', `url(${U})`, `url("${U}")`, `@import "${U}";`, `a{background:u\\72l(${U})}`, `b{background-image:image-set("${U}" 1x)}`, `javascript:console.log('E2PWN')`, 'text/html', 'open', 'closed', 'refresh', `0;url=${U}`, U, 'data:image/gif;base64,R0lGODlhAQABAAAAACw=', '#frag', 'attributes', 'childNodes']

  E2.fuzzDoc = (seed, sink) => {
    const next = E2.rng(seed), int = (n) => Math.floor(next() * n), pick = (l) => l[int(l.length)]
    const mild = seed % 2 === 0, names = mild ? MILD : NAMES
    const U = `${sink}/f${seed}`, T = text(U), str = () => Array.from({ length: 1 + int(mild ? 2 : 4) }, () => pick(T)).join('')
    const frames = new Map(), doc = document.implementation.createHTMLDocument()
    let budget = 4 + int(mild ? 16 : 24)
    const build = (d, parentNs, depth) => {
      const r = next()
      if (r < 0.25) return d.createTextNode(str())
      if (r < 0.28) return d.createComment(str())
      const ns = next() < (mild ? 0.9 : 0.75) ? parentNs : pick([H, S, M])
      let name = pick(names[ns])
      if (mild && ns !== parentNs) name = ns === S ? 'svg' : ns === M ? 'math' : name
      let el
      try { el = d.createElementNS(ns, name) } catch { return d.createTextNode(name) }
      for (let i = int(mild ? 3 : 4); i > 0; i--) {
        const a = pick(ATTRS), v = a === 'encoding' ? 'text/html' : a === 'shadowrootmode' ? pick(['open', 'closed']) : str()
        try {
          if (a === 'xlink:href' && next() < 0.7) el.setAttributeNS(X, pick(['xlink:href', 'q:href']), v)
          else if (next() < 0.15) el.setAttributeNS(null, a.toUpperCase(), v)
          else el.setAttribute(a, v)
        } catch {}
      }
      if (ns === H && name === 'iframe' && depth < 3) { const inner = document.implementation.createHTMLDocument(); fill(inner.body, H, depth + 1); frames.set(el, inner) }
      const into = ns === H && el.localName === 'template' && el.content && next() < 0.85 ? el.content : el
      if (ns === H && next() < 0.15) { try { fill(el.attachShadow({ mode: next() < 0.9 ? 'open' : 'closed' }), H, depth + 1) } catch {} }
      fill(into, ns, depth + 1)
      return el
    }
    const fill = (node, ns, depth) => { const d = node.ownerDocument; for (let i = int(depth < 2 ? 5 : 3); i > 0 && budget > 0 && depth < 6; i--) { budget--; try { node.append(build(d, ns, depth)) } catch {} } }
    while (budget > 8) fill(doc.body, H, 0), budget--
    if (!mild && next() < 0.1) fill(doc.head, H, 1)
    return { doc, mild, frameDoc: (el) => frames.get(el) }
  }

  E2.soup = (seed) => {
    const next = E2.rng(seed), int = (n) => Math.floor(next() * n), pick = (l) => l[int(l.length)]
    const tags = [...new Set([...NAMES[H].filter((n) => n !== 'a:b'), ...NAMES[S], ...NAMES[M], ...words('thead th label keygen wbr area param fieldset legend address center nav main em code object applet')])]
    const attrs = words('onload onerror href src style shadowrootmode encoding=text/html color=1 id name type=hidden title xlink:href srcdoc')
    const vals = ['x', 'open', 'closed', 'text/html', "console.log('E2PWN')", 'javascript:console.log(1)', 'http://x.invalid/a', 'data:,', '#f', '</style><img src=x onerror=1>', '>', '"', "'"]
    const bits = ['x', ' ', '\n', '\0', '&amp', '&lt;', '<!--', '-->', '<!', '<?', '</', '<', '>', '"', "'", '=', '<![CDATA[', ']]>', '<!DOCTYPE html>', '</br>', '</p>', '<svg><![CDATA[<img>]]>', '&#x0D;', 'url(http://x.invalid/c)']
    let out = next() < 0.8 ? '<!DOCTYPE html>' : ''
    for (let i = 3 + int(30); i > 0; i--) {
      const r = next()
      if (r < 0.5) {
        out += '<' + pick(tags)
        for (let k = int(3); k > 0; k--) { const a = pick(attrs); out += ' ' + a + (a.includes('=') ? '' : next() < 0.8 ? `=${pick(['"', "'", ''])}${pick(vals)}${pick(['"', "'", ''])}` : '') }
        out += next() < 0.1 ? '/>' : next() < 0.95 ? '>' : ''
      } else if (r < 0.75) out += '</' + pick(tags) + '>'
      else out += pick(bits)
    }
    return out
  }

  // Random stylesheets, half rule-shaped and half token soup, to test the CSS scanner against real requests.
  E2.cssFuzz = (seed, sink) => {
    const next = E2.rng(seed), int = (n) => Math.floor(next() * n), pick = (l) => l[int(l.length)]
    let k = 0
    const U = () => `${sink}/s${seed}-${k++}`
    const q = (v) => pick([`"${v}"`, `'${v}'`])
    const fn = () => pick(['url', 'URL', 'u\\72l', '\\75 rl', 'ur\\6c ', '\\000075rl'])
    const value = (d = 0) => pick([
      () => `${fn()}(${U()})`, () => `${fn()}( ${q(U())} )`, () => `image-set(${q(U())} 1x)`, () => `-webkit-image-set(${fn()}(${q(U())}) 1x)`,
      () => `image-set(var(--a) 1x)`, () => `image-set(${q(U())} type("image/png"))`, () => `cross-fade(${q(U())}, ${q(U())}, 50%)`,
      () => `-webkit-cross-fade(${fn()}(${U()}), none, 50%)`, () => `image(${q(U())})`, () => `var(--b)`, () => `src(${q(U())})`,
      () => `image-set(attr(data-u) 1x)`, () => `image-set(if(else: ${q(U())}) 1x)`, () => (d < 2 ? `image-set(${value(d + 1)} 1x, ${value(d + 1)} 2x)` : 'none'),
    ])()
    const rule = () => pick([
      () => `#t${int(6)}{${pick(['background', 'background-image', 'list-style-image', 'border-image', 'mask-image', 'cursor', 'content'])}:${value()}${pick(['', ',auto'])}}`,
      () => `:root{--a:${q(U())};--b:${value()}}`, () => `${pick(['@import', '@\\69mport', '@IMPORT', '@im\\port'])} ${pick([q(U()), `${fn()}(${U()})`])};`,
      () => `@font-face{font-family:f;src:${fn()}(${q(U())})}#t1{font-family:f}`, () => `#t2::after{content:${value()}}`,
      () => `@media (min-width:1px){#t3{background:${value()}}}`, () => `/*${pick(['', '"', '{'])}*/#t4{background:${value()}}`,
    ])()
    const noise = ['"', "'", '(', ')', '{', '}', ';', '\\', '\n', '/*', '*/', '<!--', '-->', '</style>', '<', 'url(', '@', ':', ' ', '\r', '\f', '\0', '#', ',']
    let css = Array.from({ length: 1 + int(6) }, rule).join(pick(['', '\n']))
    if (next() < 0.5) for (let i = 1 + int(4); i > 0; i--) { const at = int(css.length); css = css.slice(0, at) + pick(noise) + css.slice(at + (next() < 0.3 ? 1 : 0)) }
    return { css, data: U() }
  }
})()
