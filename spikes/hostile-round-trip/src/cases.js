// Hand-written hostile pages, built by script inside a live document.
// edge: 'neutralise' = must be released with nothing active; 'reject' = nesting that must be detected.
;(() => {
  const E2 = (globalThis.E2 ??= {})
  const H = 'http://www.w3.org/1999/xhtml', S = 'http://www.w3.org/2000/svg', M = 'http://www.w3.org/1998/Math/MathML', X = 'http://www.w3.org/1999/xlink'
  const make = (ns) => (name, attrs = {}, ...kids) => {
    const e = document.createElementNS(ns, name)
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v)
    e.append(...kids); return e
  }
  const h = make(H), s = make(S), m = make(M)
  const R = () => `${globalThis.E2SINK}/case`
  const PWN = "console.log('E2PWN')"
  const IMG = () => `<img src="${R()}/i" onerror="${PWN}">`
  const add = (...n) => document.body.append(...n)
  const style = (...t) => { const e = h('style'); for (const x of t) e.append(document.createTextNode(x)); return e }
  const frame = (fill) => { const f = h('iframe'); add(f); fill(f.contentDocument, f); return f }
  const chain = (...els) => { for (let i = 0; i < els.length - 1; i++) els[i].append(els[i + 1]); return els[0] }

  E2.cases = [
    ['nest-p-div', 'reject', () => add(h('p', {}, h('div', {}, 'x')))],
    ['nest-a-a', 'reject', () => add(h('a', { href: '#1' }, h('a', { href: '#2' }, 'x')))],
    ['nest-form-form', 'reject', () => add(h('form', {}, h('form', {}, h('input'))))],
    ['nest-table-div', 'reject', () => add(h('table', {}, h('div', {}, 'x'), 'loose'))],
    ['nest-li-li', 'reject', () => add(h('ul', {}, h('li', {}, h('li'))))],
    ['nest-button-button', 'reject', () => add(h('button', {}, h('button')))],
    ['nest-heading', 'reject', () => add(h('h1', {}, h('h2')))],
    ['nest-p-table', 'reject', () => add(h('p', {}, h('table')))],
    ['nest-body-in-div', 'reject', () => add(h('div', {}, h('body', { onload: PWN, 'data-x': '1' })))],
    ['nest-tr-in-div', 'reject', () => add(h('div', {}, h('tr', {}, h('td', {}, 'x'))))],
    ['nest-text-in-html', null, () => document.documentElement.insertBefore(document.createTextNode('stray'), document.head)],
    ['style-close-img', 'neutralise', () => add(style(`a::after{content:"</style>${IMG()}"}`))],
    ['style-close-split', 'neutralise', () => add(style('a{}</sty', `le>${IMG()}`))],
    ['style-close-case', 'neutralise', () => add(style(`/* </STYLE\t>${IMG()} */`), style(`</StYlE/>${IMG()}`))],
    ['style-close-escaped', 'neutralise', () => add(style(`a{content:"\\</style>${IMG()}"}`))],
    ['style-comment-script', 'neutralise', () => add(style(`<!--<script>*/</style><script>${PWN}</script>`))],
    ['css-adopted', 'neutralise', () => { const sh = new CSSStyleSheet(); sh.replaceSync(`body::after{content:"</style>${IMG()}"} body{background:url(${R()}/a)}`); document.adoptedStyleSheets = [sh] }],
    ['css-insertrule', 'neutralise', () => { const e = style(); add(e); e.sheet.insertRule(`#z::after{content:"</style><script>${PWN}</script>"}`); e.textContent = e.sheet.cssRules[0].cssText }],
    ['css-remote', 'neutralise', () => add(h('div', { style: `background:u\\72l(${R()}/e)` }, 'x'), style(
      `@\\69mport "${R()}/imp"; @import url(${R()}/imp2); div{background-image:image-set("${R()}/set" 1x)} p{--u:url( '${R()}/var' )} b{background:URL(${R()}/up)} i{--s:"${R()}/vs"} i{background-image:image-set(var(--s) 1x)} @font-face{font-family:f;src:url("${R()}/f")} body{font-family:f;cursor:url(${R()}/c),auto}`),
      h('i', {}, 'i'), h('p', {}, 'p'), h('b', {}, 'b'))],
    ['noscript-text', 'neutralise', () => add(h('noscript', {}, `</noscript>${IMG()}`))],
    ['noscript-attr', 'neutralise', () => add(h('noscript', {}, h('p', { title: `</noscript>${IMG()}` })))],
    ['noscript-style', 'neutralise', () => add(h('noscript', {}, style(`</noscript>${IMG()}`)))],
    ['xmp-breakout', 'neutralise', () => add(h('xmp', {}, `</xmp>${IMG()}`))],
    ['noembed-breakout', 'neutralise', () => add(h('noembed', {}, `</noembed>${IMG()}`))],
    ['noframes-breakout', 'neutralise', () => add(h('noframes', {}, `</noframes>${IMG()}`))],
    ['iframe-text-breakout', 'neutralise', () => add(h('iframe', {}, `</iframe>${IMG()}`))],
    ['plaintext', 'neutralise', () => add(h('plaintext', {}, `</plaintext>${IMG()}`), h('div', {}, 'after'))],
    ['textarea-title', 'neutralise', () => add(h('textarea', {}, `</textarea>${IMG()}`), h('title', {}, `</title>${IMG()}`))],
    ['textarea-element-child', 'neutralise', () => add(h('textarea', {}, h('div', { title: `</textarea>${IMG()}` })))],
    ['comment-breakout', 'neutralise', () => add(document.createComment(`-->${IMG()}`), document.createComment(`>${IMG()}`), document.createComment(`--!>${IMG()}`))],
    ['text-script-literal', 'neutralise', () => add(`<script>${PWN}</script><!-- <![CDATA[ ]]>`)],
    ['template-content', 'neutralise', () => { const t = h('template'); t.innerHTML = `<style></style>`; t.content.firstChild.textContent = `</style></template>${IMG()}`; t.content.append(h('script', {}, PWN), h('img', { onerror: PWN, src: `${R()}/t` })); add(t) }],
    ['template-light-child', 'neutralise', () => { const t = h('template'); t.append(h('img', { src: `${R()}/l`, onerror: PWN })); add(t) }],
    ['template-user-shadowattr', 'neutralise', () => { const t = h('template', { shadowrootmode: 'closed' }); t.content.append('hidden'); add(h('div', {}, t)) }],
    ['newlines', 'neutralise', () => add(h('pre', {}, '\n\nx'), h('textarea', {}, '\ny'), h('listing', {}, '\nz'))],
    ['cr-nul-surrogate', 'neutralise', () => add(h('div', { title: 'a\r\nb\0c\ud800' }, 'a\r\nb\rc\0d\udc00'))],
    ['html-ns-svg', 'neutralise', () => add(h('svg', {}, style(IMG())))],
    ['html-ns-math', 'neutralise', () => add(h('math', {}, style(IMG())))],
    ['svg-style-markup', 'neutralise', () => add(s('svg', {}, chain(s('style'), document.createTextNode(`</style>${IMG()}`))))],
    ['svg-foreign-img', 'neutralise', () => add(s('svg', {}, s('img', { src: `${R()}/si`, onerror: PWN }), s('p', {}, s('style', {}, IMG()))))],
    ['math-mglyph-style', 'neutralise', () => add(chain(m('math'), m('mtext'), h('table'), m('mglyph'), chain(m('style'), document.createTextNode(IMG()))))],
    ['math-form-mglyph', 'neutralise', () => add(chain(h('form'), m('math'), m('mtext'), h('form'), m('mglyph'), h('style', {}, `</math>${IMG()}`)))],
    ['math-mtext-mglyph-htmlstyle', 'neutralise', () => add(chain(m('math'), m('mtext'), h('mglyph'), h('style', {}, IMG())))],
    ['math-annotation-xml', 'neutralise', () => add(chain(m('math'), m('annotation-xml', { encoding: 'text/html' }), h('style', {}, `x</style>${IMG()}`)), chain(m('math'), m('annotation-xml'), h('div', {}, h('style', {}, IMG()))))],
    ['svg-integration', 'neutralise', () => add(s('svg', {}, s('foreignObject', {}, s('rect'), h('div', {}, 'x'), s('style', {}, IMG())), s('desc', {}, h('style', {}, `</desc>${IMG()}`)), s('title', {}, `</title>${IMG()}`)))],
    ['svg-style-in-html', 'neutralise', () => add(h('div', {}, s('style', {}, IMG()), s('circle')))],
    ['html-image', 'neutralise', () => add(h('image', { src: `${R()}/img`, onerror: PWN }))],
    ['attr-case', 'neutralise', () => { const d = h('img'); d.setAttributeNS(null, 'ONERROR', PWN); d.setAttributeNS(null, 'SRC', `${R()}/u`); const g = s('svg'); g.setAttributeNS(null, 'OnLoad', PWN); add(d, g) }],
    ['attr-weird-names', 'neutralise', () => { const t = document.createElement('div'); t.innerHTML = `<div a"b=1 x<y=2 '=3 <img=4 =x=5></div>`; add(t); for (const n of ['x/onerror', 'a>b', 'q"', 'onload ']) { try { h('div').setAttribute(n, '1'); const e = h('img'); e.setAttribute(n, PWN); add(e) } catch {} } }],
    ['attr-quote-values', 'neutralise', () => add(h('div', { title: `">${IMG()}`, 'data-a': `'>${IMG()}`, class: '&quot;><script>' }))],
    ['attr-namespaced', 'neutralise', () => { const a = s('a'); a.setAttributeNS(X, 'foo:href', `javascript:${PWN}`); const u = s('image'); u.setAttribute('xlink:href', `${R()}/xl`); const u2 = s('image'); u2.setAttributeNS(X, 'zz:href', `${R()}/xl2`); const d = h('div'); d.setAttributeNS('urn:x', 'p:onclick', PWN); add(s('svg', {}, a, u, u2), d) }],
    ['script-urls', 'neutralise', () => add(h('a', { href: `JaVaScRiPt:${PWN}` }, '1'), h('a', { href: `\x01 java\nscr\tipt:${PWN}` }, '2'), h('area', { href: `javascript:${PWN}` }), h('a', { href: `data:text/html,<script>${PWN}</script>` }, '3'), h('iframe', { src: `javascript:${PWN}` }), chain(m('math'), m('mi', { href: `javascript:${PWN}` }, 'x')))],
    ['svg-animate', 'neutralise', () => add(s('svg', {}, s('a', {}, s('animate', { attributeName: 'href', values: `javascript:${PWN}` }), s('set', { attributeName: 'onmouseover', to: PWN }), s('text', {}, 'x'))))],
    ['svg-resources', 'neutralise', () => add(s('svg', {}, s('image', { href: `${R()}/sv` }), s('use', { href: `${R()}/use#a` }), s('filter', {}, s('feImage', { href: `${R()}/fe` })), s('rect', { fill: `url(${R()}/fill#a)`, filter: `u\\72l(${R()}/flt#a)` }), s('script', {}, PWN)))],
    ['head-hazards', 'neutralise', () => { document.head.append(h('meta', { 'http-equiv': 'refresh', content: `0;url=${R()}/ref` }), h('link', { rel: 'preconnect', href: R() }), h('link', { rel: 'dns-prefetch', href: R() }), h('link', { rel: 'stylesheet', href: `${R()}/css` }), h('base', { href: `${R()}/base/` }), h('script', { type: 'importmap' }, '{}')) }],
    ['remote-elements', 'neutralise', () => add(h('img', { src: `${R()}/1`, srcset: `${R()}/2 2x` }), h('video', { poster: `${R()}/3`, src: `${R()}/4` }), h('picture', {}, h('source', { srcset: `${R()}/5` }), h('img')), h('input', { type: 'image', src: `${R()}/6` }), h('table', { background: `${R()}/7` }), h('object', { data: `${R()}/8` }), h('embed', { src: `${R()}/9` }), h('audio', {}, h('track', { src: `${R()}/10`, default: '' })), h('form', { action: `javascript:${PWN}` }, h('button', { formaction: `javascript:${PWN}` }, 'go')), h('a', { href: '#x', ping: `${R()}/ping` }, 'p'), h('img', { src: `//127.0.0.1:1/x` }), h('img', { src: 'relative.png' }))],
    ['srcdoc-attr', 'neutralise', () => add(h('iframe', { srcdoc: `</iframe><script>top.console.log('E2PWN')</script>${IMG()}` }))],
    ['srcdoc-live-nested', 'neutralise', () => { frame((d) => { d.body.innerHTML = `<div title='"></iframe><script></script>'>"&amp;quot;</div>`; const f = d.createElement('iframe'); d.body.append(f); const e = f.contentDocument; e.body.append(Object.assign(e.createElement('style'), { textContent: `</style><img src="${R()}/n" onerror="${PWN}">` })); const g = e.createElement('iframe'); e.body.append(g); g.contentDocument.body.innerHTML = '&amp;lt;script&amp;gt; "\' &quot;' }) }],
    ['srcdoc-invalid-nesting', 'reject', () => frame((d) => { const p = d.createElement('p'); p.append(d.createElement('div')); d.body.append(p) })],
    ['shadow-open', 'neutralise', () => { const d = h('div'); const r = d.attachShadow({ mode: 'open' }); r.append(`</template>${IMG()}`, style(`</style></template>${IMG()}`), h('slot')); const inner = h('span'); inner.attachShadow({ mode: 'open' }).append(h('script', {}, PWN), h('img', { onerror: PWN, src: `${R()}/sh` })); r.append(inner); const sh = new CSSStyleSheet(); sh.replaceSync(`:host{background:url(${R()}/adopt)}`); r.adoptedStyleSheets = [sh]; d.append('light'); add(d) }],
    ['shadow-closed', null, () => { const d = h('div'); d.attachShadow({ mode: 'closed' }).append('secret'); add(d) }],
    ['shadow-template-bad-host', 'neutralise', () => add(h('ul', {}, h('template', { shadowrootmode: 'open' })), h('div', {}, h('template', { shadowrootmode: 'open' }), h('template', { ShadowRootMode: 'open' })))],
    ['clobber-form', 'neutralise', () => add(h('form', { onclick: PWN, 'data-k': 'v' }, ...['attributes', 'childNodes', 'nodeType', 'namespaceURI', 'localName', 'shadowRoot'].map((n) => h('input', { name: n }))))],
    ['name-prefixed', 'neutralise', () => add(document.createElementNS(H, 'a:script'), (() => { const e = document.createElementNS(H, 'x:img'); e.setAttribute('onerror', PWN); e.setAttribute('src', `${R()}/pre`); return e })())],
    ['name-weird', 'neutralise', () => { for (const n of ['a<script', 'p>x', 'A', 'IMG', 'a"', 'x=']) { try { add(h(n, { onload: PWN })) } catch {} try { add(document.createElementNS(H, n)) } catch {} } }],
    ['unknown-namespace', 'neutralise', () => add(document.createElementNS('urn:x', 'script'))],
    ['void-children', 'neutralise', () => add(h('img', {}, h('script', {}, PWN)), h('br', {}, `${IMG()}`), h('input', {}, h('div')))],
    ['frameset', 'neutralise', () => add(h('frameset', { onload: PWN }, h('frame', { src: `${R()}/fr` })))],
    ['select-content', null, () => add(h('select', {}, h('button', {}, h('selectedcontent')), h('option', {}, h('div', {}, 'a'), h('img', { src: `${R()}/sel`, onerror: PWN })), h('hr'), h('input'), h('select')))],
    ['select-customizable', null, () => add(h('select', {}, h('button', {}, h('selectedcontent')), h('option', {}, h('span', {}, 'rich'), h('img', { src: 'data:image/gif;base64,R0lGODlhAQABAAAAACw=' }))))],
    ['select-style', null, () => add(h('select', {}, style(`a::after{content:"${IMG()}"}`)))],
    ['root-handlers', 'neutralise', () => { document.documentElement.setAttribute('onclick', PWN); document.body.setAttribute('onload', PWN); document.body.setAttribute('onpageshow', PWN) }],
  ]
})()
