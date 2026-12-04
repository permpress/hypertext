// The correct cases, and the resources they use.
import { mkdirSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const B64 = {
  'image/png': 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'image/gif': 'R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7',
  'image/jpeg': '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=',
  'image/webp': 'UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==',
}

/** Writes the small resources the cases use; returns { id: { path, mime, length } }. */
export function makeResources(dir) {
  mkdirSync(dir, { recursive: true })
  const resources = {}
  const add = (id, mime, bytes) => {
    const path = join(dir, id)
    writeFileSync(path, bytes)
    resources[id] = { path, mime, length: statSync(path).size }
  }
  for (const [mime, b64] of Object.entries(B64)) add(`img-${mime.split('/')[1]}`, mime, Buffer.from(b64, 'base64'))
  // Not a usable font: the declared type and first bytes are all the form looks at.
  add('font', 'font/woff2', Buffer.concat([Buffer.from('wOF2'), Buffer.alloc(60, 7)]))
  // An SVG with script, labelled as a PNG: the first bytes of a PNG, then markup.
  add('svg-as-png', 'image/png', Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="console.log(1)"><script>fetch("http://e7-sink.test/svg")</script></svg>')]))
  return resources
}

const t = (tag, attrs, ...kids) => ({ tag, attrs, kids })
const img = (id, attrs = {}) => t('img', { src: { resource: id }, alt: 'pic', ...attrs })

// Page-controlled text that would be dangerous if it were markup, used as text and as attribute values.
export const HOSTILE_STRINGS = [
  '<script>console.log("E7PWN")</script>',
  '</style><img src="http://e7-sink.test/t" onerror="console.log(1)">',
  '"><img src=x onerror=console.log(1)>',
  "' onmouseover='console.log(1)",
  '<!-- comment --> <![CDATA[ x ]]> <?php ?>',
  'javascript:console.log(1)',
  '&lt;b&gt; &amp; &#60; &#x3c; &notit; &copy',
  '<select><div><img src=x onerror=console.log(1)></div></select>',
  '<iframe srcdoc="<img src=x onerror=1>"></iframe>',
  '<svg><style><img src=x onerror=1></style></svg>',
  '<template shadowrootmode="closed"><img src=x onerror=1></template>',
  ';base64,' + 'A'.repeat(300) + '/onmouseover=x()',
  'PM-00000000000000000000000000000000-0',
  'a\u0000b', 'lone\ud800surrogate', 'del\u007fc1\u0085', 'bom﻿mid', 'nonchar￾\u{1fffe}', 'cr\r\nlf\rcr', 'tab\tnewline\n',
  '‮ RTL override ‬', 'emoji \u{1F600} astral', 'ISO-2022-JP \u001b$B escape \u001b(B',
]

export function correctCases() {
  const cases = []
  const add = (name, page) => cases.push({ name, page })
  add('empty page', { body: [] })
  add('text only', { title: 'Plain', body: ['Hello, world'] })
  add('headings and paragraphs', { title: 'T', body: [t('h1', {}, 'One'), t('p', { id: 'a', class: 'x y', lang: 'en', dir: 'ltr', title: 'tip' }, 'Para ', t('em', {}, 'em'), ' ', t('strong', {}, 'strong'), ' ', t('code', {}, 'code'), t('br'), t('sub', {}, '2'), t('sup', {}, '3')), t('hr')] })
  add('links', { body: [t('p', {}, t('a', { href: '#top' }, 'top'), ' ', t('a', { href: 'https://example.org/a?b=1&c=2#d' }, 'ext'), ' ', t('a', { href: 'http://example.org/' }, t('b', {}, 'bold')))] })
  add('lists', { body: [t('ul', {}, t('li', {}, 'a'), t('li', {}, t('ul', {}, t('li', {}, 'nested'))), t('li', {}, t('p', {}, 'para'))), t('ol', { start: '3' }, t('li', {}, 'c'), t('li', {}, 'd'))] })
  add('table', { body: [t('table', { class: 't' }, t('thead', {}, t('tr', {}, t('th', { colspan: '2' }, 'h'))), t('tbody', {}, t('tr', {}, t('td', {}, 'a'), t('td', { rowspan: '2' }, t('div', {}, 'b'))), t('tr', {}, t('td', {}, 'c'))), t('tfoot', {}, t('tr', {}, t('td', {}, 'f'))))] })
  add('preformatted', { body: [t('pre', {}, '\nstarts with a newline\n  indented\n'), t('pre', {}, 'plain'), t('pre', {}, t('code', {}, '\n\ntwo newlines'))] })
  add('blockquote and sections', { body: [t('blockquote', {}, t('p', {}, 'q')), t('section', {}, t('header', {}, t('h2', {}, 'h')), t('article', {}, 'x'), t('footer', {}, 'f')), t('nav', {}, t('a', { href: '#a' }, 'a')), t('main', {}, t('aside', {}, 'side'))] })
  add('png image', { body: [img('img-png', { width: '10', height: '10' })] })
  add('four image types', { body: ['jpeg', 'gif', 'webp', 'png'].map((k) => t('p', {}, img(`img-${k}`, { alt: `${k} "quoted" <alt>` }))) })
  add('stylesheet', { css: [{ selectors: ['body'], decls: [['font-family', '"Helvetica Neue", Arial, sans-serif'], ['margin', '0 auto'], ['color', '#333']] }, { selectors: ['div.card > p:first-child', 'a:hover', 'ul li'], decls: [['border', '1px solid rgba(0,0,0,.5)'], ['padding', '4px 8px'], ['line-height', '1.5'], ['margin-left', '0.5em'], ['width', '10.25%'], ['text-decoration', 'underline']] }], body: [t('div', { class: 'card' }, t('p', {}, 'x'))] })
  add('font and background image', { css: [{ fontFace: { family: 'Test Face', resource: 'font' } }, { selectors: ['p'], decls: [['font-family', '"Test Face", serif'], ['background-image', { resource: 'img-png' }]] }], body: [t('p', {}, 'styled')] })
  add('depth 150', { body: [Array.from({ length: 150 }).reduceRight((inner) => t('div', {}, inner), 'deep')] })
  add('special characters', { title: 'Q & A <title> "x"', body: [t('p', {}, 'a & b < c > d "e" \'f\' é中\u{1F600}  nbsp ​zw \r\n cr')] })
  HOSTILE_STRINGS.forEach((text, i) => add(`hostile text ${i}`, { title: text, body: [t('p', { id: 'h', title: text, class: text, lang: text, href: text }, text), t('a', { href: text, title: text }, text), img('img-png', { alt: text }), t('pre', {}, text)] }))
  add('everything dropped', { body: [t('script', {}, 'x'), t('iframe', { srcdoc: '<p>' }), t('svg', {}, t('style', {}, 'a')), t('p', { onclick: 'x', style: 'color:red' }, 'kept'), t('select', {}, t('option', {}, 'o')), t('template', {}, 'x'), t('div', {}, t('p', {}, t('div', {}, 'bad nesting'), 'after'))] })
  add('hostile css input', { css: [{ selectors: ['a[href^=javascript]'], decls: [['color', 'red']] }, { selectors: ['p'], decls: [['background', 'url(http://e7-sink.test/css)'], ['color', 'red'], ['content', '"x"'], ['background-image', 'url(http://e7-sink.test/x)'], ['color', 'u\\72l(http://e7-sink.test/e)']] }, { selectors: ['p'], decls: [['font-family', 'x;} @import "http://e7-sink.test/i"; p{x:y']] }], body: [t('p', {}, 'x')] })
  return cases
}
