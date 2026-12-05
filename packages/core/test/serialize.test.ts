import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  chooseTokenPrefix,
  createTokenCounter,
  type NodeOp,
  PackmeinError,
  RECORD_LIMITS,
  serializeFrame,
  type TreeElement,
} from '../src/index.ts'
import {
  bodyHtml,
  build,
  contextFor,
  frameRecord,
  h,
  loadedResource,
  lossCodes,
  POLICY_LITERAL,
  SCAFFOLD_HEAD,
  serializePage,
  serializeRoot,
} from './helpers.ts'

const body = (...children: Parameters<typeof serializePage>[0]) => bodyHtml(serializePage(children))

test('the text fixture gives the exact string and tree, and no loss', () => {
  const page = h(
    'html',
    { lang: 'en' },
    h('head', {}, h('meta', { charset: 'utf-8' }), h('title', {}, 'Plain text')),
    '\n',
    h(
      'body',
      {},
      h('h1', {}, 'Field notes on paper boats'),
      h('p', {}, 'A paper boat floats until its folds drink enough water.'),
      h('p', {}, 'Waxed paper lasts longer.'),
      h('ul', {}, h('li', {}, 'Café, naïve and 東京'), h('li', {}, 'Folded twice')),
      h('p', { hidden: '' }, 'Not shown'),
    ),
  )
  const result = serializeRoot(page)
  assert.equal(
    result.html,
    `<!doctype html><html lang="en"><head>${SCAFFOLD_HEAD}<title>Plain text</title></head>` +
      '<body><h1>Field notes on paper boats</h1>' +
      '<p>A paper boat floats until its folds drink enough water.</p>' +
      '<p>Waxed paper lasts longer.</p>' +
      '<ul><li>Café, naïve and 東京</li><li>Folded twice</li></ul>' +
      '<p hidden="">Not shown</p></body></html>',
  )
  assert.deepEqual(result.losses, [])
  assert.equal(result.tree.doctypeName, 'html')
  assert.equal(result.tree.compatMode, 'standards')
  assert.deepEqual(result.tree.extra, [])
  assert.deepEqual(result.tree.root.attributes, [['lang', 'en']])
  const [head, bodyElement] = result.tree.root.children as TreeElement[]
  const element = (
    name: string,
    children: TreeElement['children'],
    attributes: [string, string][] = [],
  ): TreeElement => ({
    namespace: 'html',
    name,
    attributes,
    children,
  })
  assert.deepEqual(
    head,
    element('head', [
      element('meta', [], [['charset', 'utf-8']]),
      element(
        'meta',
        [],
        [
          ['http-equiv', 'content-security-policy'],
          ['content', POLICY_LITERAL],
        ],
      ),
      element(
        'meta',
        [],
        [
          ['http-equiv', 'x-dns-prefetch-control'],
          ['content', 'off'],
        ],
      ),
      element('title', ['Plain text']),
    ]),
  )
  assert.deepEqual(
    bodyElement,
    element('body', [
      element('h1', ['Field notes on paper boats']),
      element('p', ['A paper boat floats until its folds drink enough water.']),
      element('p', ['Waxed paper lasts longer.']),
      element('ul', [element('li', ['Café, naïve and 東京']), element('li', ['Folded twice'])]),
      element('p', ['Not shown'], [['hidden', '']]),
    ]),
  )
})

test('text is escaped in the string and plain in the tree', () => {
  const result = serializePage([h('p', {}, 'a<b&c>d')])
  assert.equal(bodyHtml(result), '<p>a&lt;b&amp;c&gt;d</p>')
  const paragraph = (result.tree.root.children[1] as TreeElement).children[0] as TreeElement
  assert.deepEqual(paragraph.children, ['a<b&c>d'])
})

test('attribute values are double-quoted and escaped', () => {
  assert.equal(body(h('p', { title: 'a"b&c<d>' }, 'x')), '<p title="a&quot;b&amp;c&lt;d&gt;">x</p>')
})

test('pre, listing and textarea get one more newline in the string and none in the tree', () => {
  for (const name of ['pre', 'listing', 'textarea']) {
    const result = serializePage([h(name, {}, '\n\nx')])
    assert.equal(bodyHtml(result), `<${name}>\n\n\nx</${name}>`)
    const element = (result.tree.root.children[1] as TreeElement).children[0] as TreeElement
    assert.deepEqual(element.children, ['\n\nx'])
  }
})

test('the extra newline is only for a text that starts the element', () => {
  assert.equal(body(h('pre', {}, h('b', {}, 'x'), '\ny')), '<pre><b>x</b>\ny</pre>')
  assert.equal(body(h('pre', {}, 'a\n')), '<pre>a\n</pre>')
})

test('lone surrogates and NUL become U+FFFD, and a carriage return becomes a reference', () => {
  const result = serializePage([h('p', {}, 'a\ud800b\u0000c\r\nd')])
  assert.equal(bodyHtml(result), '<p>a�b�c&#13;\nd</p>')
  const paragraph = (result.tree.root.children[1] as TreeElement).children[0] as TreeElement
  assert.deepEqual(paragraph.children, ['a�b�c\r\nd'])
})

test('adjacent text, also around a dropped element, is one string in the tree', () => {
  const result = serializePage([h('p', {}, 'one', 'two', h('script', {}, 'x'), 'three', '')])
  const paragraph = (result.tree.root.children[1] as TreeElement).children[0] as TreeElement
  assert.deepEqual(paragraph.children, ['onetwothree'])
  assert.equal(bodyHtml(result), '<p>onetwothree</p>')
})

test('event handler attributes go in any letter case, with one loss', () => {
  const result = serializePage([h('p', { ONERROR: '1', onclick: '1', OnLoad: '1', id: 'k' }, 'x')])
  assert.equal(bodyHtml(result), '<p id="k">x</p>')
  assert.deepEqual(result.losses, [
    { code: 'attribute-dropped', detail: 'ONERROR (1), onclick (1), OnLoad (1)' },
  ])
})

test('attribute names outside the HTML pattern and prefixed names go', () => {
  const names = ['a"b', '1x', 'xlink:href', 'zz:href', 'xml:lang', 'Class', 'a b']
  const attributes = Object.fromEntries(names.map((name) => [name, 'v']))
  assert.equal(body(h('p', { ...attributes, id: 'k' }, 'x')), '<p id="k">x</p>')
})

test('an attribute in another namespace goes', () => {
  const ops: NodeOp[] = build(h('html', {}, h('head'), h('body', {}, h('p', {}, 'x'))))
  const paragraph = ops.find((op) => op.op === 'element' && op.name === 'p')
  assert.ok(paragraph && paragraph.op === 'element')
  paragraph.attributes.push({
    name: 'href',
    namespace: 'http://www.w3.org/1999/xlink',
    value: '#a',
  })
  const result = serializeFrame(frameRecord(), ops, contextFor())
  assert.equal(bodyHtml(result), '<p>x</p>')
})

test('shadowroot and attributionsrc attributes go', () => {
  assert.equal(
    body(
      h(
        'div',
        { shadowrootmode: 'open', shadowrootdelegatesfocus: '', attributionsrc: '', id: 'k' },
        'x',
      ),
    ),
    '<div id="k">x</div>',
  )
})

test('the second of two attributes with one name goes, as a parser would drop it', () => {
  const ops = build(h('html', {}, h('head'), h('body', {}, h('p', { id: 'a' }, 'x'))))
  const paragraph = ops.find((op) => op.op === 'element' && op.name === 'p')
  assert.ok(paragraph && paragraph.op === 'element')
  paragraph.attributes.push({ name: 'id', value: 'b' })
  const twice = serializeFrame(frameRecord(), ops, contextFor())
  assert.equal(bodyHtml(twice), '<p id="a">x</p>')
  assert.equal(lossCodes(twice).join(), 'attribute-dropped')
})

test('xmp and plaintext become pre with escaped text', () => {
  assert.equal(
    body(h('xmp', {}, '</xmp><img src=x onerror=1>'), h('plaintext', {}, '<b>x')),
    '<pre>&lt;/xmp&gt;&lt;img src=x onerror=1&gt;</pre><pre>&lt;b&gt;x</pre>',
  )
})

test('an element named svg, math or mglyph in HTML is dropped with its subtree', () => {
  const result = serializePage([
    h('svg', {}, h('p', {}, 'a')),
    h('math', {}, 'b'),
    h('mglyph'),
    h('p', {}, 'kept'),
  ])
  assert.equal(bodyHtml(result), '<p>kept</p>')
  assert.deepEqual(lossCodes(result), ['element-dropped'])
})

test('an element in the svg or math namespace is dropped with foreign-content-dropped', () => {
  const svg = { ...h('circle'), namespace: 'svg' as const }
  const math = { ...h('mi'), namespace: 'math' as const }
  const result = serializePage([h('p', {}, 'a'), svg, math])
  assert.equal(bodyHtml(result), '<p>a</p>')
  assert.deepEqual(result.losses, [
    { code: 'foreign-content-dropped', detail: 'svg:circle (1), math:mi (1)' },
  ])
})

test('an element name outside the HTML pattern is dropped with its subtree', () => {
  const result = serializePage([
    h('SCRIPT', {}, 'x'),
    h('a b', {}, h('p', {}, 'inner')),
    h('p', {}, 'kept'),
  ])
  assert.equal(bodyHtml(result), '<p>kept</p>')
})

test('an iframe is dropped until frames are written', () => {
  const result = serializePage([h('iframe', { src: 'x' }, 'text'), h('p', {}, 'kept')])
  assert.equal(bodyHtml(result), '<p>kept</p>')
})

test('links with a script, data, file, blob or vbscript scheme lose their href', () => {
  for (const href of [
    'javascript:1',
    'data:text/html,x',
    'file:///etc/passwd',
    'blob:x',
    'vbscript:x',
  ]) {
    assert.equal(body(h('a', { href }, 'x')), '<a>x</a>', href)
  }
})

test('the scheme is judged after a browser would clean the address', () => {
  for (const href of [
    'java\tscript:1',
    ' JAVASCRIPT:1',
    'JaVaScRiPt:1',
    ' data:x',
    'about:srcdoc#t',
    'other.html',
    '//host/x',
    '\u0001javascript:1',
  ]) {
    assert.equal(body(h('a', { href }, 'x')), '<a>x</a>', JSON.stringify(href))
  }
})

test('fragment, http, https, mailto and tel links stay as written', () => {
  for (const href of [
    '#x',
    'https://example.com/',
    'http://example.com/?a=1&b=2',
    'mailto:a@b.c',
    'TEL:+1',
  ]) {
    assert.equal(body(h('a', { href }, 'x')), `<a href="${href.replace('&', '&amp;')}">x</a>`)
  }
})

test('href on an element that is not a link goes', () => {
  assert.equal(body(h('div', { href: 'https://example.com/' }, 'x')), '<div>x</div>')
})

test('a string address on img src is dropped with reference-dropped', () => {
  const result = serializePage([h('img', { src: 'http://remote/x.png', alt: 'a' })])
  assert.equal(bodyHtml(result), '<img alt="a">')
  assert.deepEqual(result.losses, [{ code: 'reference-dropped', detail: 'src (1)' }])
})

test('a loaded resource becomes a data address with a token, and one use', () => {
  const context = contextFor(loadedResource('r1', 'image/png'))
  const result = serializePage([h('img', { src: { resource: 'r1' } })], { context })
  assert.equal(bodyHtml(result), '<img src="data:image/png;base64,tok00000000">')
  assert.deepEqual(result.uses, [{ handle: 'r1', token: 'tok00000000', mediaType: 'image/png' }])
  assert.deepEqual(result.losses, [])
})

test('the same handle on two elements gives two uses with different tokens', () => {
  const context = contextFor(loadedResource('r1', 'image/png'))
  const result = serializePage(
    [h('img', { src: { resource: 'r1' } }), h('img', { src: { resource: 'r1' } })],
    { context },
  )
  assert.deepEqual(
    result.uses.map((use) => use.token),
    ['tok00000000', 'tok00000001'],
  )
})

test('tokens stay unique across frames that share a counter', () => {
  const context = contextFor(loadedResource('r1', 'image/png'))
  const first = serializePage([h('img', { src: { resource: 'r1' } })], { context })
  const second = serializePage([h('img', { src: { resource: 'r1' } })], { context })
  assert.notEqual(first.uses[0]?.token, second.uses[0]?.token)
})

test('video poster, audio, video and source take their resources', () => {
  const context = contextFor(
    loadedResource('p', 'image/webp'),
    loadedResource('m', 'video/mp4'),
    loadedResource('a', 'audio/ogg'),
  )
  const result = serializePage(
    [
      h(
        'video',
        { poster: { resource: 'p' }, src: { resource: 'm' } },
        h('source', { src: { resource: 'm' } }),
      ),
      h('audio', { src: { resource: 'a' } }),
    ],
    { context },
  )
  assert.deepEqual(
    result.uses.map((use) => use.mediaType),
    ['image/webp', 'video/mp4', 'video/mp4', 'audio/ogg'],
  )
  assert.deepEqual(result.losses, [])
})

test('a media type that is markup, absent or in the wrong slot drops the attribute', () => {
  const types = ['image/svg+xml', 'text/html', undefined, 'video/webm', 'image/png; charset=x']
  for (const mediaType of types) {
    const context = contextFor(loadedResource('r1', mediaType))
    const result = serializePage([h('img', { src: { resource: 'r1' } })], { context })
    assert.equal(bodyHtml(result), '<img>', String(mediaType))
    assert.deepEqual(lossCodes(result), ['media-type-refused'])
    assert.deepEqual(result.uses, [])
  }
  const context = contextFor(loadedResource('r1', 'image/png'))
  const wrongSlot = serializePage([h('video', { src: { resource: 'r1' } })], { context })
  assert.deepEqual(lossCodes(wrongSlot), ['media-type-refused'])
})

test('a media type is read in lowercase and written in lowercase', () => {
  const context = contextFor(loadedResource('r1', 'IMAGE/PNG'))
  const result = serializePage([h('img', { src: { resource: 'r1' } })], { context })
  assert.equal(result.uses[0]?.mediaType, 'image/png')
})

test('a resource that did not load, or has no record, drops the attribute with resource-unreadable', () => {
  const failed = { ...loadedResource('r1', 'image/png'), status: 'failed' as const }
  for (const context of [contextFor(failed), contextFor()]) {
    const result = serializePage([h('img', { src: { resource: 'r1' } })], { context })
    assert.equal(bodyHtml(result), '<img>')
    assert.deepEqual(result.losses, [{ code: 'resource-unreadable', detail: 'r1 (1)' }])
  }
})

test('a resource on any other attribute is dropped with reference-dropped', () => {
  const context = contextFor(loadedResource('r1', 'image/png'))
  const result = serializePage(
    [h('div', { 'data-x': { resource: 'r1' }, srcset: { resource: 'r1' } }, 'x')],
    { context },
  )
  assert.equal(bodyHtml(result), '<div>x</div>')
  assert.deepEqual(result.losses, [{ code: 'reference-dropped', detail: 'data-x (1), srcset (1)' }])
})

test('chooseTokenPrefix gives pm and 32 hex characters, and draws again after a clash', () => {
  const draws = ['a'.repeat(32), 'b'.repeat(32)]
  let drawn = 0
  const prefix = chooseTokenPrefix(['text', `x pm${'a'.repeat(32)} y`], () => draws[drawn++] ?? '')
  assert.equal(prefix, `pm${'b'.repeat(32)}`)
  assert.equal(drawn, 2)
})

test('chooseTokenPrefix with the default source gives different random prefixes', () => {
  const first = chooseTokenPrefix([])
  assert.match(first, /^pm[0-9a-f]{32}$/)
  assert.notEqual(first, chooseTokenPrefix([]))
})

test('chooseTokenPrefix refuses a source that gives a short nonce or repeats itself', () => {
  assert.throws(() => chooseTokenPrefix([], () => 'abc'), { code: 'UNSAFE_OUTPUT' })
  const fixed = 'c'.repeat(32)
  assert.throws(() => chooseTokenPrefix([`pm${fixed}`], () => fixed), PackmeinError)
})

test('a forgeable prefix is joined in the output; a nonce is not', () => {
  const split = [
    h('p', {}, 'pmtok', h('script', {}), 'en00000000'),
    h('img', { src: { resource: 'r1' } }),
  ]
  const weak = serializePage(split, {
    context: { ...contextFor(loadedResource('r1', 'image/png')), tokenPrefix: 'pmtoken' },
  })
  assert.equal(weak.html.split('pmtoken').length - 1, 2)

  const nonce = chooseTokenPrefix(['pmtok', 'en00000000'])
  const strong = serializePage(split, {
    context: { ...contextFor(loadedResource('r1', 'image/png')), tokenPrefix: nonce },
  })
  assert.equal(strong.html.split(nonce).length - 1, 1)
})

test('createTokenCounter pads to 8 characters in base 36', () => {
  const next = createTokenCounter()
  assert.equal(next(), '00000000')
  for (let count = 0; count < 34; count += 1) next()
  assert.equal(next(), '0000000z')
  assert.equal(next(), '00000010')
})

test('a lang of 200 characters and a dir of 5 go, and the charset stays in the first 1,024 bytes', () => {
  const page = h('html', { lang: 'x'.repeat(200), dir: 'ltr!!' }, h('head'), h('body', {}, 'x'))
  const result = serializeRoot(page)
  assert.ok(result.html.startsWith(`<!doctype html><html><head><meta charset="utf-8">`))
  assert.ok(result.html.indexOf('<meta charset') < 1024)
  assert.deepEqual(result.losses, [{ code: 'attribute-dropped', detail: 'lang (1), dir (1)' }])
})

test('the longest kept lang and dir keep the charset inside the first 1,024 bytes', () => {
  const page = h('html', { lang: '"'.repeat(64), dir: '&&&&' }, h('head'), h('body'))
  const result = serializeRoot(page)
  assert.deepEqual(result.losses, [])
  assert.ok(result.html.indexOf('<meta charset') + '<meta charset="utf-8">'.length <= 1024)
})

test('other attributes of html and head go with a loss', () => {
  const page = h(
    'html',
    { class: 'no-js', lang: 'fr', dir: 'rtl' },
    h('head', { profile: 'x' }),
    h('body'),
  )
  const result = serializeRoot(page)
  assert.ok(result.html.startsWith('<!doctype html><html lang="fr" dir="rtl"><head>'))
  assert.deepEqual(result.losses, [{ code: 'attribute-dropped', detail: 'class (1), profile (1)' }])
})

test('meta refresh, meta charset, base and link in the head are not written, and only the others lose', () => {
  const result = serializePage([], {
    head: [
      h('meta', { 'http-equiv': 'refresh', content: '0;url=x' }),
      h('meta', { charset: 'iso-2022-jp' }),
      h('base', { href: 'https://x/' }),
      h('link', { rel: 'stylesheet', href: 'x.css' }),
      h('meta', { name: 'viewport', content: 'width=device-width' }),
    ],
  })
  assert.equal(
    result.html,
    `<!doctype html><html><head>${SCAFFOLD_HEAD}<meta name="viewport" content="width=device-width"></head><body></body></html>`,
  )
  assert.deepEqual(result.losses, [
    { code: 'element-dropped', detail: 'meta (1), base (1), link (1)' },
  ])
})

test('a meta with charset leaves no loss', () => {
  assert.deepEqual(serializePage([], { head: [h('meta', { charset: 'utf-8' })] }).losses, [])
})

test('script, noscript, noembed, noframes, object, embed, applet, param and template are dropped', () => {
  const names = [
    'script',
    'noscript',
    'noembed',
    'noframes',
    'object',
    'embed',
    'applet',
    'param',
    'template',
  ]
  const result = serializePage(names.map((name) => h(name, {}, '</x><img src=x onerror=1>')))
  assert.equal(bodyHtml(result), '')
})

test('style elements, style attributes, stylesheet records and state records give one loss each', () => {
  const result = serializePage(
    [h('style', {}, 'p{}'), h('p', { style: 'color:red' }, 'x'), h('div', { style: 'x' })],
    {
      ignored: [
        { kind: 'stylesheet', frame: 0, scope: 0, segments: ['p{}'] },
        { kind: 'state', frame: 0, node: 4, state: { type: 'checked', checked: true } },
        { kind: 'state', frame: 0, node: 5, state: { type: 'open', open: true } },
      ],
    },
  )
  assert.equal(bodyHtml(result), '<p>x</p><div></div>')
  assert.deepEqual(result.losses, [
    {
      code: 'style-dropped',
      detail: 'stylesheet record (1), style element (1), style attribute (2)',
    },
    { code: 'state-dropped', detail: 'state record (2)' },
  ])
})

test('a quirks-mode frame is written as standards, with a loss', () => {
  const result = serializeRoot(h('html', {}, h('head'), h('body')), contextFor(), [], 'quirks')
  assert.equal(result.tree.compatMode, 'standards')
  assert.deepEqual(result.losses, [{ code: 'quirks-mode-changed', detail: 'quirks (1)' }])
})

test('title and textarea keep their text and lose element children', () => {
  const result = serializePage([h('textarea', {}, 'a', h('b', {}, 'x'), 'c')], {
    head: [h('title', {}, 't', h('b', {}, 'x'))],
  })
  assert.equal(result.html.includes('<title>t</title>'), true)
  assert.equal(bodyHtml(result), '<textarea>ac</textarea>')
  assert.deepEqual(result.losses, [{ code: 'invalid-nesting-dropped', detail: 'b (2)' }])
})

test('whitespace between head and body is dropped without a loss, and other text in html is written after the body', () => {
  const quiet = serializeRoot(h('html', {}, h('head'), ' \n', h('body', {}, 'x')))
  assert.equal(quiet.html.includes('</head><body>'), true)
  assert.deepEqual(quiet.losses, [])

  const stray = serializeRoot(h('html', {}, h('head'), h('body', {}, 'x'), 'text', h('p', {}, 'y')))
  assert.ok(stray.html.endsWith('<body>x</body>text<p>y</p></html>'))
  assert.deepEqual(stray.tree.root.children.slice(2), [
    'text',
    { namespace: 'html', name: 'p', attributes: [], children: ['y'] },
  ])
})

test('nesting that HTML cannot express is written as recorded', () => {
  const result = serializePage([h('p', {}, h('div', {}, 'x'))])
  assert.equal(bodyHtml(result), '<p><div>x</div></p>')
  assert.deepEqual(result.losses, [])
})

test('a void element has no end tag', () => {
  assert.equal(body(h('p', {}, 'a', h('br'), 'b', h('img'))), '<p>a<br>b<img></p>')
})

test('a head or body missing from the records is written empty, and the order is head then body', () => {
  assert.equal(
    serializeRoot(h('html')).html,
    `<!doctype html><html><head>${SCAFFOLD_HEAD}</head><body></body></html>`,
  )
  const swapped = serializeRoot(
    h('html', {}, h('body', {}, 'b'), h('head', {}, h('title', {}, 't'))),
  )
  assert.ok(swapped.html.endsWith('<title>t</title></head><body>b</body></html>'))
})

test('a shadow root and everything in it is not written, and is reported', () => {
  const ops = build(h('html', {}, h('head'), h('body', {}, h('div', {}, h('p', {}, 'light')))))
  const host = ops.find((op) => op.op === 'element' && op.name === 'div')
  assert.ok(host)
  const last = ops.length + 1
  ops.push({ op: 'shadow', id: last, host: host.id, mode: 'open' })
  ops.push({
    op: 'element',
    id: last + 1,
    parent: last,
    namespace: 'html',
    name: 'b',
    attributes: [],
  })
  ops.push({ op: 'text', id: last + 2, parent: last + 1, text: 'shadow' })
  const result = serializeFrame(frameRecord(), ops, contextFor())
  assert.equal(bodyHtml(result), '<div><p>light</p></div>')
  assert.deepEqual(result.losses, [{ code: 'element-dropped', detail: '#shadow-root (1)' }])
})

test('a root that is not html is refused with INVALID_INPUT', () => {
  assert.throws(() => serializeRoot(h('div')), { code: 'INVALID_INPUT' })
  assert.throws(() => serializeFrame(frameRecord(), [], contextFor()), { code: 'INVALID_INPUT' })
})

test('operations out of order or out of shape are refused', () => {
  const element = (id: number, parent: number, name = 'p'): NodeOp => ({
    op: 'element',
    id,
    parent,
    namespace: 'html',
    name,
    attributes: [],
  })
  const text = (id: number, parent: number): NodeOp => ({ op: 'text', id, parent, text: 'x' })
  const cases: NodeOp[][] = [
    [element(1, 0, 'html'), element(2, 9)],
    [element(1, 0, 'html'), element(1, 1)],
    [element(1, 0, 'html'), element(2, 0)],
    [element(1, 0, 'html'), text(2, 1), element(3, 2)],
    [text(1, 0), element(2, 0, 'html')],
    [element(1, 0, 'html'), { op: 'shadow', id: 2, host: 9, mode: 'open' }],
    [element(0, 0, 'html')],
  ]
  for (const ops of cases)
    assert.throws(() => serializeFrame(frameRecord(), ops, contextFor()), { code: 'INVALID_INPUT' })
})

test('limits on operations, text, attributes and depth are refused with INVALID_INPUT', () => {
  const html: NodeOp = {
    op: 'element',
    id: 1,
    parent: 0,
    namespace: 'html',
    name: 'html',
    attributes: [],
  }
  const tooLong = 'x'.repeat(RECORD_LIMITS.textLength + 1)
  assert.throws(
    () =>
      serializeFrame(
        frameRecord(),
        [html, { op: 'text', id: 2, parent: 1, text: tooLong }],
        contextFor(),
      ),
    { code: 'INVALID_INPUT' },
  )

  const attribute = { name: 'title', value: 'x'.repeat(RECORD_LIMITS.attributeLength + 1) }
  assert.throws(
    () => serializeFrame(frameRecord(), [{ ...html, attributes: [attribute] }], contextFor()),
    { code: 'INVALID_INPUT' },
  )

  const many: NodeOp[] = [html]
  for (let id = 2; id <= RECORD_LIMITS.nodes + 1; id += 1)
    many.push({ op: 'text', id, parent: 1, text: 'x' })
  assert.throws(() => serializeFrame(frameRecord(), many, contextFor()), { code: 'INVALID_INPUT' })

  const deep: NodeOp[] = [html]
  for (let id = 2; id <= 600; id += 1)
    deep.push({ op: 'element', id, parent: id - 1, namespace: 'html', name: 'div', attributes: [] })
  assert.throws(() => serializeFrame(frameRecord(), deep, contextFor()), { code: 'INVALID_INPUT' })
})

test('a text that is exactly at the limit is accepted', () => {
  const html: NodeOp = {
    op: 'element',
    id: 1,
    parent: 0,
    namespace: 'html',
    name: 'html',
    attributes: [],
  }
  const text = 'x'.repeat(RECORD_LIMITS.textLength)
  const result = serializeFrame(
    frameRecord(),
    [html, { op: 'text', id: 2, parent: 1, text }],
    contextFor(),
  )
  assert.ok(result.html.includes(text))
})

test('a loss lists at most 20 names, then says how many more', () => {
  const names = Array.from({ length: 23 }, (_, index) => `n${index}`)
  const result = serializePage([
    h('p', Object.fromEntries(names.map((name) => [`on${name}`, '1'])), 'x'),
  ])
  const detail = result.losses[0]?.detail ?? ''
  assert.equal(detail.split(', ').length, 21)
  assert.ok(detail.endsWith(', and 3 more'))
})

test('a loss detail is shortened and holds no control character from a page name', () => {
  const result = serializePage([h('p', { [`on${'y'.repeat(100)}\n`]: '1' })])
  const detail = result.losses[0]?.detail ?? ''
  assert.ok(detail.length < 60)
  assert.equal(/[^\x20-\x7e]/.test(detail), false)
})

test('nesting of 512 elements is accepted and 513 is refused', () => {
  const chain = (depth: number): NodeOp[] =>
    Array.from({ length: depth }, (_, index) => ({
      op: 'element' as const,
      id: index + 1,
      parent: index,
      namespace: 'html' as const,
      name: index === 0 ? 'html' : 'div',
      attributes: [],
    }))
  assert.doesNotThrow(() => serializeFrame(frameRecord(), chain(512), contextFor()))
  assert.throws(() => serializeFrame(frameRecord(), chain(513), contextFor()), {
    code: 'INVALID_INPUT',
  })
})

test('shapes that JSON could hold but the types forbid are refused, not written', () => {
  const html = { op: 'element', id: 1, parent: 0, namespace: 'html', name: 'html', attributes: [] }
  const child = (change: object) => ({
    op: 'element',
    id: 2,
    parent: 1,
    namespace: 'html',
    name: 'div',
    attributes: [],
    ...change,
  })
  const badChildren: (object | null)[] = [
    child({ name: ['script'] }),
    child({ name: ['meta'], attributes: [{ name: 'http-equiv', value: 'refresh' }] }),
    child({ namespace: 'xml' }),
    child({ attributes: undefined }),
    child({ attributes: [{ name: ['onclick'], value: 'x' }] }),
    child({ attributes: [{ name: 'src', value: { resource: {} } }] }),
    child({ attributes: [{ name: 'src', value: 5 }] }),
    { op: 'text', id: 2, parent: 1, text: 5 },
    { op: 'text', id: 2.5, parent: 1, text: 'x' },
    { op: 'comment', id: 2, parent: 1 },
    null,
  ]
  for (const bad of badChildren) {
    const ops = [html, bad] as unknown as NodeOp[]
    assert.throws(
      () => serializeFrame(frameRecord(), ops, contextFor()),
      { code: 'INVALID_INPUT' },
      JSON.stringify(bad),
    )
  }
})

test('a shadow root inside a shadow root is dropped with it, with one loss', () => {
  const element = (id: number, parent: number, name: string): NodeOp => ({
    op: 'element',
    id,
    parent,
    namespace: 'html',
    name,
    attributes: [],
  })
  const ops: NodeOp[] = [
    element(1, 0, 'html'),
    element(2, 1, 'body'),
    element(3, 2, 'x-a'),
    { op: 'shadow', id: 4, host: 3, mode: 'open' },
    element(5, 4, 'x-b'),
    { op: 'shadow', id: 6, host: 5, mode: 'closed' },
    element(7, 6, 'p'),
  ]
  const result = serializeFrame(frameRecord(), ops, contextFor())
  assert.equal(bodyHtml(result), '<x-a></x-a>')
  assert.deepEqual(result.losses, [{ code: 'element-dropped', detail: '#shadow-root (1)' }])
})

test('an element with more attributes than the limit is refused, and many attributes are quick', () => {
  const attributes = (count: number) =>
    Array.from({ length: count }, (_, index) => ({ name: `a${index}`, value: 'x' }))
  const html = (count: number): NodeOp => ({
    op: 'element',
    id: 1,
    parent: 0,
    namespace: 'html',
    name: 'html',
    attributes: attributes(count),
  })
  assert.throws(
    () =>
      serializeFrame(frameRecord(), [html(RECORD_LIMITS.attributesPerElement + 1)], contextFor()),
    { code: 'INVALID_INPUT' },
  )
  const body: NodeOp = {
    op: 'element',
    id: 2,
    parent: 1,
    namespace: 'html',
    name: 'body',
    attributes: attributes(RECORD_LIMITS.attributesPerElement),
  }
  const result = serializeFrame(frameRecord(), [html(0), body], contextFor())
  assert.equal(result.tree.root.children.length, 2)
})

test('a second resource attribute with the same name takes no token', () => {
  const context = contextFor(loadedResource('r1', 'image/png'))
  const ops = build(h('html', {}, h('head'), h('body', {}, h('img', { src: { resource: 'r1' } }))))
  const image = ops.find((op) => op.op === 'element' && op.name === 'img')
  assert.ok(image && image.op === 'element')
  image.attributes.push({ name: 'src', value: { resource: 'r1' } })
  const result = serializeFrame(frameRecord(), ops, context)
  assert.equal(result.uses.length, 1)
  assert.equal(result.html.includes(result.uses[0]?.token ?? 'missing'), true)
  assert.equal(result.html.split('data:image/png').length, 2)
})

test('srcdoc, lowsrc and dynsrc on a page element are dropped', () => {
  assert.equal(
    body(h('div', { srcdoc: '<script>x</script>', lowsrc: 'a', dynsrc: 'b', id: 'k' })),
    '<div id="k"></div>',
  )
})

test('a meta that holds both charset and http-equiv is reported', () => {
  const result = serializePage([], {
    head: [
      h('meta', { charset: 'utf-8', 'http-equiv': 'refresh' }),
      h('meta', { 'HTTP-EQUIV': 'refresh' }),
    ],
  })
  assert.deepEqual(result.losses, [{ code: 'element-dropped', detail: 'meta (2)' }])
})

test('a second body, a second head and an html inside the body are written as recorded', () => {
  const result = serializeRoot(
    h('html', {}, h('head'), h('body', {}, h('html', {}, 'x')), h('body', {}, 'two'), h('head')),
  )
  assert.ok(result.html.endsWith('<body><html>x</html></body><body>two</body><head></head></html>'))
})

test('a token prefix or counter that is not letters and digits is refused', () => {
  assert.throws(() => serializePage([], { context: { ...contextFor(), tokenPrefix: '' } }), {
    code: 'INVALID_INPUT',
  })
  assert.throws(() => serializePage([], { context: { ...contextFor(), tokenPrefix: 'a"b' } }), {
    code: 'INVALID_INPUT',
  })
  const context = { ...contextFor(loadedResource('r1', 'image/png')), nextToken: () => '=' }
  assert.throws(() => serializePage([h('img', { src: { resource: 'r1' } })], { context }), {
    code: 'INVALID_INPUT',
  })
})
