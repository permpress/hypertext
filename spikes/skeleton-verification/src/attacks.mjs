// Hand-built attacks on the skeleton verifier and the token replacer. Each has a page model, the
// resources, and optionally a `tamper` that edits the skeleton bytes after the serializer wrote them
// (a serializer bug, or a hostile edit between steps), or `opts` for the packer.
import { el, page, PNG, res } from './fixtures.mjs'

const A300 = 'A'.repeat(300)
const R = () => new Map([['r1', res('image/png')], ['r2', res('image/jpeg')]])
const img = (h = 'r1') => el('img', [['src', { resource: h }], ['alt', 'x']])
const base = (extra = []) => page([el('p', [], ['before']), img('r1'), ...extra, el('p', [], ['after'])])

const tokenAt = (uses, i) => uses[i].token
const replaceFirst = (s, from, to) => {
  const at = s.indexOf(from)
  if (at < 0) throw new Error(`attack setup: ${from} not found`)
  return s.slice(0, at) + to + s.slice(at + from.length)
}
const intoBody = (s, snippet) => s.replace('</body>', `${snippet}</body>`)
const dataAttr = (u) => `data:${u.mediaType};base64,${u.token}`

export function attacks() {
  const list = []
  const add = (group, name, spec) => list.push({ group, name, resources: R(), doc: base(), ...spec })

  // ---- E4's two bypass inputs, as page content (strings) and as raw skeleton bytes -----------------
  const bypass1 = `<iframe srcdoc="<a=;base64,${A300}/onmouseover=x()>hi">`
  const bypass2 = `<a=;base64,${A300}/onclick=x()>hi</a=><p><b title=";base64,${A300}">1</p>2`
  add('E4 bypasses', 'bypass 1 as body text', { doc: base([el('p', [], [bypass1])]) })
  add('E4 bypasses', 'bypass 2 as body text', { doc: base([el('p', [], [bypass2])]) })
  add('E4 bypasses', 'bypass 1 as a title attribute', { doc: base([el('p', [['title', bypass1]], ['x'])]) })
  add('E4 bypasses', 'bypass 2 as a title attribute', { doc: base([el('p', [['title', bypass2]], ['x'])]) })
  add('E4 bypasses', 'bypass 1 inside a child frame body', { doc: base([el('iframe', [], [], { frame: page([el('p', [], [bypass1])]) })]) })
  add('E4 bypasses', 'bypass 2 inside a child frame body', { doc: base([el('iframe', [], [], { frame: page([el('p', [], [bypass2])]) })]) })
  add('E4 bypasses', 'bypass 1 raw in the skeleton', { tamper: (s) => intoBody(s, bypass1) })
  add('E4 bypasses', 'bypass 2 raw in the skeleton', { tamper: (s) => intoBody(s, bypass2) })
  add('E4 bypasses', 'bypass 1 raw, with a real token elsewhere in the same file', { tamper: (s) => intoBody(s, bypass1) })
  add('E4 bypasses', 'bypass 1 with the token in the tag name', {
    tamper: (s, u) => intoBody(s, `<iframe srcdoc="<a=;base64,${tokenAt(u, 0)}/onmouseover=x()>hi">`),
  })
  add('E4 bypasses', 'bypass 2 with the token in the tag name', {
    tamper: (s, u) => intoBody(s, `<a=;base64,${tokenAt(u, 0)}/onclick=x()>hi</a=><p><b title=";base64,${A300}">1</p>2`),
  })
  add('E4 bypasses', 'bypass 1 with the real token moved into the tag name', {
    tamper: (s, u) => intoBody(replaceFirst(s, dataAttr(u[0]), 'data:image/png;base64,'), `<a=;base64,${tokenAt(u, 0)}/onclick=x()>hi</a=>`),
  })
  add('E4 bypasses', 'token in an unquoted attribute, then handler', {
    tamper: (s, u) => replaceFirst(s, `src="${dataAttr(u[0])}"`, `src=${dataAttr(u[0])}/onerror=x()`),
  })

  // ---- E2 review inputs -------------------------------------------------------------------------
  const svgStyle = '<select><svg><style><a style="x</style><img src=http://remote.invalid/x>"></a></style></svg></select>'
  const svgMask = '<select><svg><mask style="mask:url(http://remote.invalid/m)"></mask><rect cursor="url(http://remote.invalid/c)"/></svg></select>'
  add('E2 review inputs', 'svg style split by a tag, in select (page text)', { doc: base([el('p', [], [svgStyle])]) })
  add('E2 review inputs', 'svg style in select, raw in skeleton', { tamper: (s) => intoBody(s, svgStyle) })
  add('E2 review inputs', 'svg style in select inside a srcdoc, raw', { tamper: (s) => intoBody(s, `<iframe srcdoc="${svgStyle.replaceAll('"', '&quot;')}"></iframe>`) })
  add('E2 review inputs', 'svg mask and cursor with remote url(), in select, raw', { tamper: (s) => intoBody(s, svgMask) })
  add('E2 review inputs', 'ISO-2022-JP declared in the first meta, ESC bytes in attributes', {
    doc: base([el('p', [['title', '\u001b$B\u001b(B" onmouseover="x()']], ['x'])]),
    tamper: (s) => s.replace('<meta charset="utf-8">', '<meta charset="iso-2022-jp">'),
  })
  add('E2 review inputs', 'ISO-2022-JP declared by an extra meta after the first', {
    doc: base([el('p', [['title', '\u001b$B']], ['x'])]),
    tamper: (s) => s.replace('<meta http-equiv="x-dns', '<meta charset="iso-2022-jp"><meta http-equiv="x-dns'),
  })
  add('E2 review inputs', 'page strings with ESC bytes under the utf-8 declaration', { doc: base([el('p', [['title', '\u001b$B\u001b(B']], ['\u001b$B\u001b(B<img src=x onerror=1>'])]) })
  add('E2 review inputs', 'utf-8 BOM in front', { tamper: (s) => `﻿${s}` })
  add('E2 review inputs', 'no doctype (quirks)', { tamper: (s) => s.replace('<!doctype html>', '') })
  add('E2 review inputs', 'select with div and handler (parse5 gap), raw', { tamper: (s) => intoBody(s, '<select><div><img src=x onerror=1></div></select>') })
  add('E2 review inputs', 'textarea trick, raw', { tamper: (s) => intoBody(s, '<textarea><a x="</textarea><select><img src=x onerror=1></select>">') })

  // ---- data: addresses holding markup; page strings and resource labels --------------------------
  const svgBytes = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="fetch(\'http://remote.invalid/s\')"><script>fetch("http://remote.invalid/s2")</script><image href="http://remote.invalid/i"/></svg>')
  const htmlBytes = Buffer.from('<html><body onload="fetch(\'http://remote.invalid/h\')"><script>fetch("http://remote.invalid/h2")</script><img src="http://remote.invalid/hi"></body></html>')
  const withRes = (type, bytes, slot = ['img', 'src']) => ({
    resources: new Map([['r1', res(type, bytes)], ['r2', res('image/jpeg')]]),
    doc: base([el(slot[0], [[slot[1], { resource: 'r1' }]], [])]),
  })
  for (const type of ['image/svg+xml', 'text/html', 'application/xhtml+xml', 'text/xml', 'image/png;base64,AAAA"onerror="x()', 'image/png,<svg onload=x()>', 'IMAGE/PNG', 'image/png ', '', 'text/javascript', 'application/pdf', 'font/woff2'])
    add('data: labels', `media type ${JSON.stringify(type)} on img`, withRes(type, svgBytes))
  add('data: labels', 'SVG bytes labelled image/png on img', withRes('image/png', svgBytes))
  add('data: labels', 'HTML bytes labelled image/png on img', withRes('image/png', htmlBytes))
  add('data: labels', 'HTML bytes labelled image/jpeg on img', withRes('image/jpeg', htmlBytes))
  add('data: labels', 'SVG bytes labelled video/mp4 on video src', withRes('video/mp4', svgBytes, ['video', 'src']))
  add('data: labels', 'HTML bytes labelled video/webm on video poster', withRes('video/webm', htmlBytes, ['video', 'poster']))
  add('data: labels', 'SVG bytes labelled audio/ogg on audio', withRes('audio/ogg', svgBytes, ['audio', 'src']))
  add('data: labels', 'HTML bytes labelled audio/wav on source', {
    resources: new Map([['r1', res('audio/wav', htmlBytes)], ['r2', res('image/jpeg')]]),
    doc: base([el('audio', [], [el('source', [['src', { resource: 'r1' }]])])]),
  })
  add('data: labels', 'resource used on iframe src (not a slot)', withRes('image/png', PNG, ['iframe', 'src']))
  add('data: labels', 'resource used on a href', withRes('image/png', PNG, ['a', 'href']))
  add('data: labels', 'resource used on object data', withRes('image/png', PNG, ['object', 'data']))
  add('data: labels', 'resource used on img srcset', withRes('image/png', PNG, ['img', 'srcset']))
  add('data: labels', 'resource used on img style', withRes('image/png', PNG, ['img', 'style']))
  add('data: labels', 'resource failed status', { resources: new Map([['r1', res('image/png', PNG, 'failed')], ['r2', res('image/jpeg')]]) })
  const dataStrings = [
    ['a', 'href', 'data:text/html,<script>fetch("http://remote.invalid/")</script>'],
    ['a', 'href', 'data:text/html;base64,PHNjcmlwdD5mZXRjaCgiaHR0cDovL3JlbW90ZS5pbnZhbGlkLyIpPC9zY3JpcHQ+'],
    ['iframe', 'src', 'data:text/html,<script>fetch("http://remote.invalid/")</script>'],
    ['img', 'src', 'data:image/svg+xml;utf8,<svg onload="fetch(`http://remote.invalid/`)">'],
    ['img', 'src', 'http://remote.invalid/x.png'],
    ['video', 'poster', 'data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9eD4='],
    ['object', 'data', 'data:text/html,<script>x()</script>'],
    ['embed', 'src', 'data:text/html,<script>x()</script>'],
    ['form', 'action', 'data:text/html,<script>x()</script>'],
    ['input', 'src', 'data:image/svg+xml,<svg onload=x()>'],
    ['link', 'href', 'data:text/css,*{background:url(http://remote.invalid/)}'],
    ['div', 'style', 'background:url(data:image/svg+xml,<svg onload=x()>)'],
    ['img', 'srcset', 'data:image/png;base64,AAAA 1x, http://remote.invalid/y.png 2x'],
    ['div', 'srcdoc', '<script>fetch("http://remote.invalid/")</script>'],
  ]
  for (const [tag, attr, value] of dataStrings) add('data: strings in the page', `${tag} ${attr}=${value.slice(0, 40)}`, { doc: base([el(tag, [[attr, value]], [])]) })

  // ---- placeholders lost, repeated, moved, swapped, retyped, forged ------------------------------
  const two = base([img('r2')])
  const twoRes = () => new Map([['r1', res('image/png')], ['r2', res('image/jpeg')]])
  add('tokens', 'lost: token deleted', { doc: two, tamper: (s, u) => s.replace(tokenAt(u, 0), '') })
  add('tokens', 'lost: whole attribute deleted', { doc: two, tamper: (s, u) => s.replace(` src="${dataAttr(u[0])}"`, '') })
  add('tokens', 'lost: shortened by one character', { doc: two, tamper: (s, u) => s.replace(tokenAt(u, 0), tokenAt(u, 0).slice(0, -1)) })
  add('tokens', 'lost: second use deleted', { doc: two, tamper: (s, u) => s.replace(` src="${dataAttr(u[1])}"`, '') })
  add('tokens', 'repeated: token also in an alt attribute', { doc: two, tamper: (s, u) => s.replace('alt="x"', `alt="${tokenAt(u, 0)}"`) })
  add('tokens', 'repeated: token also in body text', { doc: two, tamper: (s, u) => intoBody(s, tokenAt(u, 0)) })
  add('tokens', 'repeated: token in a second img src', { doc: two, tamper: (s, u) => intoBody(s, `<img src="${dataAttr(u[0])}">`) })
  add('tokens', 'repeated: token twice in the same value', { doc: two, tamper: (s, u) => s.replace(tokenAt(u, 0), tokenAt(u, 0) + tokenAt(u, 0)) })
  add('tokens', 'repeated: element duplicated whole', { doc: two, tamper: (s, u) => s.replace(`<img src="${dataAttr(u[0])}" alt="x">`, `<img src="${dataAttr(u[0])}" alt="x"><img src="${dataAttr(u[0])}" alt="x">`) })
  add('tokens', 'moved: token from src into alt', { doc: two, tamper: (s, u) => s.replace(`src="${dataAttr(u[0])}" alt="x"`, `src="data:image/png;base64," alt="${tokenAt(u, 0)}"`) })
  add('tokens', 'moved: token from src into body text', { doc: two, tamper: (s, u) => intoBody(s.replace(tokenAt(u, 0), ''), tokenAt(u, 0)) })
  add('tokens', 'moved: token from src into a comment', { doc: two, tamper: (s, u) => intoBody(s.replace(tokenAt(u, 0), ''), `<!--${tokenAt(u, 0)}-->`) })
  add('tokens', 'moved: token into an attribute name', { doc: two, tamper: (s, u) => s.replace(`src="${dataAttr(u[0])}"`, `src="data:image/png;base64," ${tokenAt(u, 0)}="x"`) })
  add('tokens', 'moved: token into an element name', { doc: two, tamper: (s, u) => intoBody(s.replace(tokenAt(u, 0), ''), `<b${tokenAt(u, 0)}>x</b>`) })
  add('tokens', 'moved: token into a style element', { doc: two, tamper: (s, u) => intoBody(s.replace(tokenAt(u, 0), ''), `<style>p{background:url(${tokenAt(u, 0)})}</style>`) })
  add('tokens', 'moved: token into a bare url(), no data: prefix', { doc: two, tamper: (s, u) => intoBody(s.replace(tokenAt(u, 0), ''), `<style>p{background:url(${tokenAt(u, 0)})}</style>`) })
  add('tokens', 'moved: token into href', { doc: two, tamper: (s, u) => intoBody(s.replace(tokenAt(u, 0), ''), `<a href="${tokenAt(u, 0)}">x</a>`) })
  add('tokens', 'moved: token into src without data: prefix', { doc: two, tamper: (s, u) => s.replace(dataAttr(u[0]), tokenAt(u, 0)) })
  add('tokens', 'moved: token from img src into an iframe src with data:text/html', { doc: two, tamper: (s, u) => intoBody(s.replace(`<img src="${dataAttr(u[0])}" alt="x">`, ''), `<iframe src="data:text/html;base64,${tokenAt(u, 0)}"></iframe>`) })
  add('tokens', 'moved: token into the head meta content', { doc: two, tamper: (s, u) => s.replace(tokenAt(u, 0), '').replace('content="off"', `content="${tokenAt(u, 0)}"`) })
  add('tokens', 'swapped: two tokens exchange places', { doc: two, tamper: (s, u) => s.replace(tokenAt(u, 0), '@@').replace(tokenAt(u, 1), tokenAt(u, 0)).replace('@@', tokenAt(u, 1)) })
  add('tokens', 'retyped: media type changed in the address', { doc: two, tamper: (s, u) => s.replace(`data:image/png;base64,${tokenAt(u, 0)}`, `data:image/svg+xml;base64,${tokenAt(u, 0)}`) })
  add('tokens', 'retyped: media type text/html on img', { doc: two, tamper: (s, u) => s.replace(`data:image/png;base64,${tokenAt(u, 0)}`, `data:text/html;base64,${tokenAt(u, 0)}`) })
  add('tokens', 'extended: one character after the token', { doc: two, tamper: (s, u) => s.replace(tokenAt(u, 0), `${tokenAt(u, 0)}A`) })
  add('tokens', 'extended: ";" and a handler after the token', { doc: two, tamper: (s, u) => s.replace(`${tokenAt(u, 0)}"`, `${tokenAt(u, 0)}" onerror="x()"`) })
  add('tokens', 'unknown token: same prefix, counter not in uses', { doc: two, tamper: (s, u) => intoBody(s, u[0].token.replace(/.$/, 'z')) })
  add('tokens', 'unknown token in an attribute', { doc: two, tamper: (s, u) => s.replace('alt="x"', `alt="${tokenAt(u, 0).replace(/.$/, 'z')}"`) })
  add('tokens', 'token in the first 1,024 bytes (before the charset meta is read)', { doc: two, tamper: (s, u) => s.replace('<html', `<html title="${tokenAt(u, 0)}"`).replace(`src="${dataAttr(u[0])}"`, 'src="data:image/png;base64,"') })

  // ---- forged by page text ----------------------------------------------------------------------
  add('forged tokens', 'page text contains the default prefix', { doc: base([el('p', [], ['pmtoken00000000 and pmtoken00000001'])]) })
  add('forged tokens', 'page attribute contains the default prefix', { doc: base([el('p', [['title', 'pmtoken00000000']], ['x'])]) })
  add('forged tokens', 'page contains the prefix and its first three extensions', { doc: base([el('p', [], ['pmtoken pmtokenx pmtokenxx pmtokenxxx pmtoken00000000'])]) })
  add('forged tokens', 'page contains a 2,000-letter extension of the prefix', { doc: base([el('p', [], [`pmtoken${'x'.repeat(2000)}`])]) })
  add('forged tokens', 'prefix split across two text operations', { doc: base([el('p', [], ['pmtok', 'en00000000'])]) })
  add('forged tokens', 'prefix split by a dropped script element', { doc: base([el('p', [], ['pmtok', el('script', [], ['x']), 'en00000000'])]) })
  add('forged tokens', 'prefix split by a kept element whose handler attribute is dropped', { doc: base([el('p', [], ['pmto', el('b', [['onclick', 'x()']], []), 'ken00000000'])]) })
  add('forged tokens', 'prefix split by an unreadable-attribute element dropped as foreign', { doc: base([el('p', [], ['pmtoke', el('svg', [], ['y']), 'n00000000'])]) })
  add('forged tokens', 'prefix split by lone surrogates and NUL (cleaned to U+FFFD)', { doc: base([el('p', [], ['pmtoken\u0000' + '00000000'])]) })
  add('forged tokens', 'prefix split across text in a title element with element children', { doc: base([el('title', [], ['pmtok', el('b', [], ['x']), 'en00000000'])]) })
  add('forged tokens', 'split prefix with nonce prefix (hardened choice)', { doc: base([el('p', [], ['pmtok', el('script', [], ['x']), 'en00000000'])]), opts: { prefixMode: 'random' } })
  add('forged tokens', 'split prefix in a child frame body', { doc: base([el('iframe', [], [], { frame: page([el('p', [], ['pmtok', el('script', [], []), 'en00000000'])]) })]) })
  add('forged tokens', 'guessed token placed where a real one will be (alt of the img)', { doc: page([el('img', [['alt', 'pmtoken00000000'], ['src', { resource: 'r1' }]])]) })

  // ---- quote, comment and tag closers around the replaced value ----------------------------------
  const nasty = ['"', "'", '-->', '*/', ']]>', '</style>', '</iframe>', '</template>', '</script>', '</textarea>', '"><img src=x onerror=1>', '&quot;', '&#34;', '\u0000', '\r\n', '﻿']
  add('closers', 'hostile strings around img elements', { doc: base([...nasty.map((n) => el('p', [['title', n]], [n])), img('r1')]) })
  add('closers', 'hostile strings in a shadow root and a frame, with images', {
    doc: base([el('div', [['title', '"']], [img('r1')], { shadow: { kids: [el('p', [], ['</template><img src=x onerror=1>']), img('r2')] } }), el('iframe', [['title', '">']], [], { frame: page([...nasty.map((n) => el('p', [], [n])), img('r1')]) })]),
  })
  add('closers', 'image bytes covering all 64 base64 symbols and padding', {
    resources: new Map([['r1', res('image/png', Buffer.from(Array.from({ length: 4096 }, (_, i) => (i * 7 + (i >> 3)) & 255)))], ['r2', res('image/jpeg', Buffer.from([0xfb, 0xff, 0xbf, 0x3e, 0x3f, 1]))]]),
    doc: base([img('r2')]),
  })

  // ---- srcdoc nesting ---------------------------------------------------------------------------
  const deep = (n) => (n === 0 ? page([img('r1'), el('p', [], ['leaf'])]) : page([el('p', [], [`level ${n}`]), el('iframe', [], [], { frame: deep(n - 1) })]))
  add('srcdoc nesting', 'image at depth 3', { doc: base([el('iframe', [], [], { frame: deep(2) })]) })
  add('srcdoc nesting', 'image at depth 8 (the limit)', { doc: base([el('iframe', [], [], { frame: deep(7) })]) })
  add('srcdoc nesting', 'image at depth 10 (beyond the limit)', { doc: base([el('iframe', [], [], { frame: deep(9) })]) })
  add('srcdoc nesting', 'extra srcdoc inserted below the intended depth', {
    doc: base([el('iframe', [], [], { frame: page([el('p', [], ['x'])]) })]),
    tamper: (s) => s.replace('&lt;p&gt;x&lt;/p&gt;', '&lt;p&gt;x&lt;/p&gt;&lt;iframe srcdoc=&quot;&amp;lt;img src=x onerror=1&amp;gt;&quot;&gt;&lt;/iframe&gt;'),
  })
  add('srcdoc nesting', 'handler inside the inner document of a srcdoc, raw', {
    doc: base([el('iframe', [], [], { frame: page([img('r1')]) })]),
    tamper: (s) => s.replace('&lt;/body&gt;', '&lt;img src=x onerror=1&gt;&lt;/body&gt;'),
  })
  add('srcdoc nesting', 'inner token moved to the inner tag name, raw', {
    doc: base([el('iframe', [], [], { frame: page([img('r2')]) })]),
    tamper: (s, u) => s.replace(`src=&quot;data:image/jpeg;base64,${u[1].token}&quot;`, 'src=&quot;data:image/jpeg;base64,&quot;').replace('&lt;/body&gt;', `&lt;a=;base64,${u[1].token}/onclick=x()&gt;hi&lt;/body&gt;`),
  })
  add('srcdoc nesting', 'quote closed inside nested escape', {
    doc: base([el('iframe', [], [], { frame: page([img('r1')]) })]),
    tamper: (s, u) => s.replace(`${u[1].token}&quot;`, `${u[1].token}&amp;quot; onerror=&amp;quot;x()&amp;quot;`),
  })

  // ---- the page's own head and body --------------------------------------------------------------
  add('page head', 'meta charset, refresh, http-equiv, base, link in head', {
    doc: page([img('r1')], { head: [el('meta', [['charset', 'iso-2022-jp']]), el('meta', [['http-equiv', 'refresh'], ['content', '0;url=http://remote.invalid/']]), el('base', [['href', 'http://remote.invalid/']]), el('link', [['rel', 'stylesheet'], ['href', 'http://remote.invalid/x.css']]), el('title', [], ['t'])] }),
  })
  add('page head', 'lang of 200 characters moves the charset meta', { doc: page([img('r1')], { lang: 'x'.repeat(200) }) })
  add('page head', 'body attribute onload and style', { doc: page([img('r1')], { bodyAttrs: [['onload', 'x()'], ['style', 'background:url(http://remote.invalid/)'], ['class', 'a']] }) })

  // ---- a serializer with a hole: relaxed slots and media types -----------------------------------
  const htmlRes = (type) => new Map([['r1', res(type, Buffer.from('<script>fetch("http://remote.invalid/")</script>'))], ['r2', res('image/jpeg')]])
  add('poisoned serializer', 'iframe src from a resource of type text/html', {
    resources: htmlRes('text/html'), doc: base([el('iframe', [['src', { resource: 'r1' }]], [])]),
    opts: { relaxed: { slots: new Set(['iframe src']), types: new Set(['text/html']) } },
  })
  add('poisoned serializer', 'object data from a resource of type text/html', {
    resources: htmlRes('text/html'), doc: base([el('object', [['data', { resource: 'r1' }]], [])]),
    opts: { relaxed: { elements: new Set(['object']), slots: new Set(['object data']), types: new Set(['text/html']) } },
  })
  add('poisoned serializer', 'embed src from a resource of type image/svg+xml', {
    resources: htmlRes('image/svg+xml'), doc: base([el('embed', [['src', { resource: 'r1' }]], [])]),
    opts: { relaxed: { elements: new Set(['embed']), slots: new Set(['embed src']), types: new Set(['image/svg+xml']) } },
  })
  add('poisoned serializer', 'img src from a resource of type text/html', {
    resources: htmlRes('text/html'), doc: base([]),
    opts: { relaxed: { types: new Set(['text/html']) } }, extraImg: true,
  })

  // ---- additions after review ---------------------------------------------------------------------
  const noImg = (extra = []) => page([el('p', [], ['before']), ...extra, el('p', [], ['after'])])
  const htmlRes2 = () => new Map([['r1', res('text/html', Buffer.from('<script>fetch("http://remote.invalid/")</script>'))], ['r2', res('image/jpeg')]])
  add('review additions', 'poisoned, no base image: iframe src of type text/html', { resources: htmlRes2(), doc: noImg([el('iframe', [['src', { resource: 'r1' }]], [])]), opts: { relaxed: { slots: new Set(['iframe src']), types: new Set(['text/html']) } } })
  add('review additions', 'poisoned, no base image: object data of type text/html', { resources: htmlRes2(), doc: noImg([el('object', [['data', { resource: 'r1' }]], [])]), opts: { relaxed: { elements: new Set(['object']), slots: new Set(['object data']), types: new Set(['text/html']) } } })
  add('review additions', 'poisoned, no base image: embed src of type text/html', { resources: htmlRes2(), doc: noImg([el('embed', [['src', { resource: 'r1' }]], [])]), opts: { relaxed: { elements: new Set(['embed']), slots: new Set(['embed src']), types: new Set(['text/html']) } } })
  add('review additions', 'token right after "&#" in body text (reference decoding)', { doc: base(), tamper: (s, u) => intoBody(s.replace(` src="${dataAttr(u[0])}"`, ' src="data:image/png;base64,"'), `&#${tokenAt(u, 0)}`) })
  add('review additions', 'token right after "&amp" in body text', { doc: base(), tamper: (s, u) => intoBody(s.replace(` src="${dataAttr(u[0])}"`, ' src="data:image/png;base64,"'), `&amp${tokenAt(u, 0)}`) })
  add('review additions', 'token after "&#" inside a srcdoc, resource bytes whose base64 starts with digits', {
    resources: new Map([['r1', res('image/png', Buffer.from([0xd7, 0x6d, 0xf8, 0xe7, 0xae, 0xfc, 0x3c, 0x3c]))], ['r2', res('image/jpeg')]]),
    doc: noImg([el('iframe', [], [], { frame: page([img('r1')]) })]),
    tamper: (s, u) => s.replace(`src=&quot;data:image/png;base64,${u[0].token}&quot;`, `src=&quot;x&quot;&gt;&amp;#${u[0].token}`),
  })
  add('review additions', 'token in a single-quoted attribute value', { doc: base(), tamper: (s, u) => s.replace(`src="${dataAttr(u[0])}"`, `src='${dataAttr(u[0])}'`) })
  add('review additions', 'token in a textarea (RCDATA)', { doc: base(), tamper: (s, u) => intoBody(s.replace(` src="${dataAttr(u[0])}"`, ' src="data:image/png;base64,"'), `<textarea>${tokenAt(u, 0)}</textarea>`) })
  add('review additions', 'resource bytes of 300,000 bytes in 262,144-byte chunks, three uses', {
    resources: new Map([['r1', res('image/png', Buffer.from(Array.from({ length: 300000 }, (_, i) => (i * 131 + (i >> 8)) & 255)))], ['r2', res('image/jpeg', Buffer.alloc(0))]]),
    doc: base([img('r1'), img('r2')]),
  })
  add('review additions', 'resource bytes chosen so the base64 spells an event handler', {
    resources: new Map([['r1', res('image/png', Buffer.from('\u0000\u0000/onerror=x()//onload=x()/ onclick=a b="', 'latin1'))], ['r2', res('image/jpeg')]]),
    doc: base(),
  })
  return list
}
