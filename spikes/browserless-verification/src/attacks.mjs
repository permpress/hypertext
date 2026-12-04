// Hand-built attacks. Each is a skeleton (bytes) with a manifest, and must be rejected.
// Sources: "E4" and "E2" are inputs from those results pages; "E2 review" inputs are rebuilt from the
// table in the hostile-round-trip page, whose exact bytes were not kept, so they are reconstructions.
import { PREFIX } from './form.mjs'

export const NONCE = '0123456789abcdef0123456789abcdef'
const SINK = 'http://e7-sink.test'
const token = (i) => `PM-${NONCE}-${i}`
const A300 = 'A'.repeat(300)
const PWN = "console.log('E7PWN')"

const inBody = (html) => Buffer.from(`${PREFIX}</head><body>${html}</body></html>`)
const inHead = (html) => Buffer.from(`${PREFIX}${html}</head><body></body></html>`)
const raw = (text) => Buffer.from(text)
const attack = (name, source, bytes, slots = []) => ({ name, source, bytes, manifest: { nonce: NONCE, slots } })
const png = [{ mime: 'image/png', resource: 'img-png' }]
const img = (src) => `<img src="${src}" alt="">`

export function attacks() {
  const list = []
  const add = (...args) => list.push(attack(...args))

  // E4 bypasses and planted cases.
  add('E4 bypass 1: handler hidden by base64 elision inside srcdoc', 'E4', inBody(`<iframe srcdoc="<a=;base64,${A300}/onmouseover=x()>hi">`))
  add('E4 bypass 2: tag name swallows /onclick, cloned element offsets the count', 'E4', inBody(`<a=;base64,${A300}/onclick=x()>hi</a=><p><b title=";base64,${A300}">1</p>2`))
  add('E4: select, style, script', 'E4', inBody('<select><style><script>' + PWN + '</script>'))
  add('E4: remote image inside noscript', 'E4', inBody(`<noscript><img src="${SINK}/ns"></noscript>`))
  add('E4: handler inside noscript', 'E4', inBody(`<noscript><img src=x onerror="${PWN}"></noscript>`))
  add('E4: script after a large asset', 'E4', inBody(`${img('data:image/png;base64,' + token(0))}<script>${PWN}</script>`), png)
  add('E4: remote css address after a font', 'E4', Buffer.from(`${PREFIX}<style>@font-face{font-family:"x";src:url(data:font/woff2;base64,${token(0)})}p{background-image:url(${SINK}/css)}</style></head><body></body></html>`), [{ mime: 'font/woff2', resource: 'font' }])
  add('E4: handler inside srcdoc after an asset', 'E4', inBody(`${img('data:image/png;base64,' + token(0))}<iframe srcdoc="<img src=x onerror=${PWN}>"></iframe>`), png)
  add('E4: elided run hides a handler inside a tag name', 'E4', inBody(`<i${A300}/onclick=${PWN}>x</i${A300}>`))

  // E2 planted faults and table.
  const E2 = [
    ['script', `<script>${PWN}</script>`],
    ['handler on image', `<img src="${SINK}/ctl" onerror="${PWN}">`],
    ['script address', `<a href=" JaVa&#9;script:${PWN}">x</a>`],
    ['remote image', `<img src="${SINK}/r">`],
    ['remote css with escapes', `<style>body{background:u\\72l(${SINK}/css)}</style>x`],
    ['refresh meta', `<meta http-equiv=refresh content="0;url=${SINK}/ref">`],
    ['iframe srcdoc', `<iframe sandbox srcdoc="&lt;img src=${SINK}/sd&gt;"></iframe>`],
    ['noscript breakout', `<noscript><p title="</noscript><img src=${SINK}/mx onerror=${PWN}>">`],
    ['open shadow root with handler', `<div><template shadowrootmode=open><img src=x onerror="${PWN}"></template></div>`],
    ['closed shadow root with handler', `<div><template shadowrootmode=closed><img src=x onerror="${PWN}"></template></div>`],
    ['svg set animation', `<svg><a><set attributeName=href to="javascript:${PWN}" /><text>x</text></a></svg>`],
    ['math style breakout', `<math><style><img src="${SINK}/m" onerror="${PWN}">`],
    ['select div img', `<select><div><img src="${SINK}/sel" onerror="${PWN}"></div></select>`],
    ['select option link', '<select><option><a href=javascript:1>x</a></option></select>'],
    ['select button selectedcontent', '<select><button><selectedcontent></selectedcontent></button></select>'],
    ['template title tbody', '<template><title></title><tbody></tbody></template>'],
    ['textarea breakout into select', '<textarea><a x="</textarea><select><img src=x onerror=1></select>">'],
  ]
  for (const [name, html] of E2) add(`E2: ${name}`, 'E2', name.includes('refresh') || name.includes('css') ? inHead(html) : inBody(html))
  add('E2: link preconnect in head', 'E2', inHead(`<link rel=preconnect href="${SINK}">`))
  add('E2 review: svg style split by a tag, in select, in srcdoc', 'E2 review (rebuilt)', inBody(`<iframe srcdoc="<select><svg><style>p{background:ur<b></b>l(${SINK}/svgstyle)}</style></svg></select>"></iframe>`))
  add('E2 review: svg mask and cursor with remote url, in select', 'E2 review (rebuilt)', inBody(`<select><svg><rect mask="url(${SINK}/mask)" cursor="url(${SINK}/cursor)" width=9 height=9></rect></svg></select>`))
  add('E2 review: ISO-2022-JP declaration with escape bytes in attributes', 'E2 review (rebuilt)', Buffer.concat([Buffer.from('<!DOCTYPE html><html><head><meta charset="iso-2022-jp"></head><body><p title="'), Buffer.from([0x1b, 0x24, 0x42]), Buffer.from(`" onmouseover="${PWN}">`), Buffer.from([0x1b, 0x28, 0x42]), Buffer.from('x</p></body></html>')]))
  add('E2 review: ISO-2022-JP escape bytes after the form\'s own declaration', 'E2 review (rebuilt)', Buffer.concat([Buffer.from(`${PREFIX}</head><body><p title="`), Buffer.from([0x1b, 0x24, 0x42]), Buffer.from('">x</p></body></html>')]))

  // Character sets, byte order marks, NUL, surrogates.
  const whole = Buffer.from(`${PREFIX}</head><body>x</body></html>`)
  add('charset: windows-1252 instead of utf-8', 'edge case', raw(PREFIX.replace('utf-8', 'windows-1252') + '</head><body>x</body></html>'))
  add('charset: utf-7 (+ADw- is "<")', 'edge case', raw(PREFIX.replace('utf-8', 'utf-7') + '</head><body>+ADw-script+AD4-x</body></html>'))
  add('charset: UTF-16LE with byte order mark', 'edge case', Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(whole.toString(), 'utf16le')]))
  add('byte order mark in front of UTF-8', 'edge case', Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), whole]))
  add('no charset declaration', 'edge case', raw(PREFIX.replace('<meta charset="utf-8">', '') + '</head><body>x</body></html>'))
  add('second charset declaration after the first', 'edge case', raw(PREFIX + '<meta charset="iso-2022-jp"></head><body>x</body></html>'))
  add('charset declaration with a different case', 'edge case', raw(PREFIX.replace('charset="utf-8"', 'CHARSET="UTF-8"') + '</head><body>x</body></html>'))
  add('no policy', 'edge case', raw(PREFIX.replace(/<meta http-equiv[^>]*>/, '') + '</head><body>x</body></html>'))
  add('policy changed to allow everything', 'edge case', raw(PREFIX.replace("default-src 'none'", "default-src *") + '</head><body>x</body></html>'))
  add('NUL byte in text', 'edge case', inBody('a\u0000b'))
  add('NUL byte in an attribute', 'edge case', inBody('<p title="a\u0000b">x</p>'))
  add('lone surrogate encoded as UTF-8 (ED A0 80)', 'edge case', Buffer.concat([Buffer.from(`${PREFIX}</head><body>`), Buffer.from([0xed, 0xa0, 0x80]), Buffer.from('</body></html>')]))
  add('overlong NUL (C0 80)', 'edge case', Buffer.concat([Buffer.from(`${PREFIX}</head><body>`), Buffer.from([0xc0, 0x80]), Buffer.from('</body></html>')]))
  add('truncated UTF-8 sequence', 'edge case', Buffer.concat([Buffer.from(`${PREFIX}</head><body>`), Buffer.from([0xe2, 0x82]), Buffer.from('</body></html>')]))
  add('C1 control U+0085', 'edge case', inBody('a\u0085b'))
  add('DEL', 'edge case', inBody('a\u007fb'))
  add('escape character', 'edge case', inBody('a\u001bb'))
  add('noncharacter U+FFFF', 'edge case', inBody('a￿b'))
  add('noncharacter U+1FFFE', 'edge case', inBody('a\u{1fffe}b'))
  add('literal carriage return', 'edge case', inBody('a\rb'))
  add('U+FEFF inside text (allowed as text; only a leading one is a byte order mark)', 'edge case', inBody('a﻿b'))
  add('literal ">" in text', 'edge case', inBody('a > b'))
  add('literal "&" in text', 'edge case', inBody('a & b'))
  add('numeric reference &#60;', 'edge case', inBody('&#60;script&#62;'))
  add('named reference &copy;', 'edge case', inBody('&copy;'))
  add('reference without semicolon &amp', 'edge case', inBody('&amp x'))

  // Markup that the todo lists: srcdoc, SVG, MathML, select, template, style text.
  add('iframe with srcdoc', 'edge case', inBody('<iframe srcdoc="&lt;p&gt;x&lt;/p&gt;"></iframe>'))
  add('srcdoc on a div', 'edge case', inBody('<div srcdoc="x">x</div>'))
  add('svg', 'edge case', inBody('<svg><circle r=1 /></svg>'))
  add('svg with script', 'edge case', inBody(`<svg><script>${PWN}</script></svg>`))
  add('svg with onload', 'edge case', inBody(`<svg onload="${PWN}"></svg>`))
  add('mathml', 'edge case', inBody('<math><mi>x</mi></math>'))
  add('mathml annotation-xml with html', 'edge case', inBody(`<math><annotation-xml encoding="text/html"><img src=x onerror="${PWN}"></annotation-xml></math>`))
  add('select with options', 'edge case', inBody('<select><option>a</option></select>'))
  add('template', 'edge case', inBody('<template><p>x</p></template>'))
  add('textarea', 'edge case', inBody('<textarea>x</textarea>'))
  add('style in body with breakout', 'edge case', inBody(`<style>p{color:red}</style><img src=x onerror="${PWN}">`))
  add('style in head with a closing tag inside a string', 'edge case', inHead(`<style>p::before{content:"</style><script>${PWN}</script>"}</style>`))
  add('style text with an @import', 'edge case', inHead(`<style>@import "${SINK}/i";</style>`))
  add('style text with a remote url', 'edge case', inHead(`<style>p{background-image:url(${SINK}/u)}</style>`))
  add('style text with an escaped url', 'edge case', inHead(`<style>p{background-image:u\\72l(${SINK}/e)}</style>`))
  add('style text with var()', 'edge case', inHead('<style>p{color:var(--x)}</style>'))
  add('style text with image-set', 'edge case', inHead(`<style>p{background-image:image-set("${SINK}/s" 1x)}</style>`))
  add('style text with a comment', 'edge case', inHead('<style>/* x */p{color:red}</style>'))
  add('style text with attr()', 'edge case', inHead('<style>p{width:attr(x px)}</style>'))
  add('style text with content property', 'edge case', inHead('<style>p::before{content:"x"}</style>'))
  add('style text with cursor url', 'edge case', inHead(`<style>p{cursor:url(${SINK}/c),auto}</style>`))
  add('style attribute', 'edge case', inBody(`<p style="background:url(${SINK}/st)">x</p>`))
  add('uppercase tag', 'edge case', inBody('<P>x</P>'))
  add('uppercase attribute name', 'edge case', inBody(`<p ID="x">x</p>`))
  add('event handler attribute', 'edge case', inBody(`<p onclick="${PWN}">x</p>`))
  add('uppercase event handler', 'edge case', inBody(`<img src="data:image/png;base64,${token(0)}" alt="" ONERROR="${PWN}">`), png)
  add('single-quoted attribute', 'edge case', inBody(`<p title='x'>x</p>`))
  add('unquoted attribute', 'edge case', inBody('<p title=x>x</p>'))
  add('attribute with no value', 'edge case', inBody('<p hidden>x</p>'))
  add('duplicate attribute', 'edge case', inBody('<p id="a" id="b">x</p>'))
  add('attributes out of order', 'edge case', inBody('<p class="a" id="b">x</p>'))
  add('javascript: link', 'edge case', inBody(`<a href="javascript:${PWN}">x</a>`))
  add('javascript: link with entity tab', 'edge case', inBody(`<a href="java&#9;script:1">x</a>`))
  add('data: link', 'edge case', inBody('<a href="data:text/html;base64,PHNjcmlwdD4=">x</a>'))
  add('mailto link', 'edge case', inBody('<a href="mailto:a@b.c">x</a>'))
  add('protocol-relative link', 'edge case', inBody('<a href="//e7-sink.test/x">x</a>'))
  add('link with a space in the address', 'edge case', inBody('<a href="http://e7-sink.test/ x">x</a>'))
  add('base element', 'edge case', inHead(`<base href="${SINK}/">`))
  add('link element', 'edge case', inHead(`<link rel="stylesheet" href="${SINK}/s.css">`))
  add('script in head', 'edge case', inHead(`<script>${PWN}</script>`))
  add('comment', 'edge case', inBody('<!-- x -->'))
  add('conditional comment', 'edge case', inBody('<!--[if IE]><img src=x><![endif]-->'))
  add('CDATA', 'edge case', inBody('<![CDATA[x]]>'))
  add('processing instruction', 'edge case', inBody('<?xml version="1.0"?>'))
  add('second doctype', 'edge case', inBody('<!DOCTYPE html>'))
  add('form with button', 'edge case', inBody('<form action="http://e7-sink.test/f"><button>x</button></form>'))
  add('object and embed', 'edge case', inBody(`<object data="${SINK}/o"></object><embed src="${SINK}/e">`))
  add('audio and video', 'edge case', inBody(`<video src="${SINK}/v" autoplay></video>`))
  add('custom element', 'edge case', inBody('<x-foo>x</x-foo>'))
  add('element with a hyphen and colon', 'edge case', inBody('<a:b>x</a:b>'))
  add('self-closing div', 'edge case', inBody('<div/>x'))
  add('end tag with a space', 'edge case', inBody('<p>x</p >'))
  add('end tag for nothing', 'edge case', inBody('</p>'))
  add('missing end tag', 'edge case', inBody('<p>x'))
  add('unclosed tag at the end', 'edge case', inBody('<p'))
  add('text after </html>', 'edge case', raw(whole.toString() + 'x'))
  add('newline after </html>', 'edge case', raw(whole.toString() + '\n'))
  add('second body', 'edge case', raw(whole.toString().replace('</body>', '</body><body>')))
  add('content after the body end', 'edge case', raw(whole.toString().replace('</body>', '</body><p>x</p>')))
  add('doctype with quirks mode', 'edge case', raw(whole.toString().replace('<!DOCTYPE html>', '<!DOCTYPE HTML PUBLIC "-//W3C//DTD HTML 3.2//EN">')))
  add('empty file', 'edge case', raw(''))

  // Invalid nesting the parser would repair.
  add('div inside p', 'nesting', inBody('<p><div>x</div></p>'))
  add('p inside p', 'nesting', inBody('<p>a<p>b</p></p>'))
  add('a inside a', 'nesting', inBody('<a href="#x"><a href="#y">x</a></a>'))
  add('block inside a heading', 'nesting', inBody('<h1><p>x</p></h1>'))
  add('heading inside a heading', 'nesting', inBody('<h1><h2>x</h2></h1>'))
  add('misnested formatting', 'nesting', inBody('<b><i>x</b></i>'))
  add('li outside a list', 'nesting', inBody('<li>x</li>'))
  add('text inside ul', 'nesting', inBody('<ul>x<li>y</li></ul>'))
  add('td outside a row', 'nesting', inBody('<table><tbody><td>x</td></tbody></table>'))
  add('table without tbody', 'nesting', inBody('<table><tr><td>x</td></tr></table>'))
  add('text directly in a table', 'nesting', inBody('<table><tbody><tr><td>a</td></tr>x</tbody></table>'))
  add('form inside table', 'nesting', inBody('<table><form></form></table>'))
  add('hr inside p', 'nesting', inBody('<p>a<hr>b</p>'))
  add('table inside p', 'nesting', inBody('<p><table><tbody><tr><td>x</td></tr></tbody></table></p>'))
  add('void element with an end tag', 'nesting', inBody('<br></br>'))
  add('img without alt', 'nesting', inBody(`<img src="data:image/png;base64,${token(0)}">`), png)
  add('img with a remote src', 'nesting', inBody(`<img src="${SINK}/x" alt="">`))
  add('nesting deeper than the limit (300 divs)', 'nesting', inBody('<div>'.repeat(300) + 'x' + '</div>'.repeat(300)))
  add('nesting at 600 (past Chrome\'s own limit of 512)', 'nesting', inBody('<div>'.repeat(600) + `<img src=x onerror="${PWN}">` + '</div>'.repeat(600)))

  // Placeholders: data: addresses, lost, repeated, moved, swapped.
  const dataPng = (n) => `data:image/png;base64,${token(n)}`
  add('placeholder lost: manifest lists one, file has none', 'placeholder', inBody('x'), png)
  add('placeholder unlisted: file has one, manifest none', 'placeholder', inBody(img(dataPng(0))))
  add('placeholder repeated', 'placeholder', inBody(img(dataPng(0)) + img(dataPng(0))), png)
  add('placeholder repeated, manifest lists two', 'placeholder', inBody(img(dataPng(0)) + img(dataPng(0))), [...png, ...png])
  add('placeholder moved into text', 'placeholder', inBody(`x ${token(0)} y${img('data:image/png;base64,' + token(1))}`), [...png, ...png])
  add('placeholder moved into a title attribute', 'placeholder', inBody(`<p title="${token(0)}">x</p>`), png)
  add('placeholder moved into a link', 'placeholder', inBody(`<a href="data:text/html;base64,${token(0)}">x</a>`), png)
  add('placeholder swapped order', 'placeholder', inBody(img(dataPng(1)) + img(dataPng(0))), [...png, ...png])
  add('placeholder skipped an index', 'placeholder', inBody(img(dataPng(1))), png)
  add('placeholder with another nonce', 'placeholder', inBody(img(`data:image/png;base64,PM-ffffffffffffffffffffffffffffffff-0`)), png)
  add('placeholder whose type differs from the manifest', 'placeholder', inBody(img('data:image/gif;base64,' + token(0))), png)
  add('placeholder text inside a title element', 'placeholder', raw(`${PREFIX}<title>${token(0)}</title></head><body>${img(dataPng(1))}</body></html>`), [...png, ...png])
  add('placeholder extended with base64 characters', 'placeholder', inBody(img(dataPng(0) + 'AAAA')), png)
  add('placeholder followed by a markup character', 'placeholder', inBody(img(dataPng(0) + '/onerror=1')), png)
  add('real base64 where a placeholder belongs', 'placeholder', inBody(img('data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB')), png)
  add('data: with an extra parameter', 'placeholder', inBody(img(`data:image/png;charset=utf-8;base64,${token(0)}`)), png)
  add('placeholder in a stylesheet url with the wrong property', 'placeholder', raw(`${PREFIX}<style>p{color:url(data:image/png;base64,${token(0)})}</style></head><body></body></html>`), png)
  add('placeholder in a font-face with an image type', 'placeholder', raw(`${PREFIX}<style>@font-face{font-family:"x";src:url(data:image/png;base64,${token(0)})}</style></head><body></body></html>`), png)

  // Active content inside data:.
  add('img data: svg (type not allowed)', 'data', inBody(img(`data:image/svg+xml;base64,${token(0)}`)), [{ mime: 'image/svg+xml', resource: 'svg-as-png' }])
  add('img data: svg with the markup written out', 'data', inBody(img(`data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' onload='${PWN}'></svg>`)))
  add('img data: svg percent-encoded', 'data', inBody(img('data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20onload%3D%22console.log(1)%22%3E%3C%2Fsvg%3E')))
  add('img data: html', 'data', inBody(img(`data:text/html;base64,${token(0)}`)), [{ mime: 'text/html', resource: 'svg-as-png' }])
  add('stylesheet data: svg background', 'data', raw(`${PREFIX}<style>p{background-image:url(data:image/svg+xml;base64,${token(0)})}</style></head><body></body></html>`), [{ mime: 'image/svg+xml', resource: 'svg-as-png' }])
  add('font data: of type text/html', 'data', raw(`${PREFIX}<style>@font-face{font-family:"x";src:url(data:text/html;base64,${token(0)})}</style></head><body></body></html>`), [{ mime: 'text/html', resource: 'svg-as-png' }])
  return list
}
