import assert from 'node:assert/strict'
import { test } from 'node:test'
import { serializeFrame, type TreeElement } from '../src/index.ts'
import {
  bodyHtml,
  build,
  contextFor,
  frameRecord,
  h,
  lossCodes,
  serializePage,
  withShadow,
} from './helpers.ts'

function firstBodyChild(tree: TreeElement): TreeElement {
  const body = tree.children[1]
  assert.ok(body && typeof body !== 'string' && 'children' in body)
  const first = body.children[0]
  assert.ok(first && typeof first !== 'string' && 'children' in first)
  return first
}

test('an open shadow root is written as a template first in its host, with the light children after', () => {
  const result = serializePage([withShadow(h('div', {}, h('span', {}, 'light')), ['shadow text'])])
  assert.equal(
    bodyHtml(result),
    '<div><template shadowrootmode="open">shadow text</template><span>light</span></div>',
  )
  const host = firstBodyChild(result.tree.root)
  const [template, light] = host.children
  assert.deepEqual(template, {
    namespace: 'html',
    name: 'template',
    attributes: [['shadowrootmode', 'open']],
    children: [],
    content: ['shadow text'],
  })
  assert.equal(typeof light === 'object' && 'name' in light && light.name, 'span')
  assert.deepEqual(result.losses, [])
})

test('a closed shadow root is written open, and no closed one is ever written', () => {
  const result = serializePage([withShadow(h('div'), [h('p', {}, 'x')], 'closed')])
  assert.equal(bodyHtml(result), '<div><template shadowrootmode="open"><p>x</p></template></div>')
  assert.equal(result.html.includes('closed'), false)
})

test('every built-in host and every custom element name takes a root', () => {
  const hosts = ['article', 'aside', 'blockquote', 'body', 'div', 'footer', 'h1', 'h6', 'header']
  for (const name of [...hosts, 'main', 'nav', 'p', 'section', 'span', 'x-widget', 'a-1']) {
    const page = h('html', {}, h('head'), h('body'))
    const host =
      name === 'body' ? withShadow(h('body'), ['s']) : h('body', {}, withShadow(h(name), ['s']))
    page.children = [h('head'), host]
    const result = serializeFrame(frameRecord(), build(page), contextFor())
    assert.ok(result.html.includes('<template shadowrootmode="open">s</template>'), name)
    assert.deepEqual(result.losses, [], name)
  }
})

test('a root on an element that cannot host one is dropped with its content', () => {
  for (const name of ['input', 'a', 'pre', 'ul', 'font-face', 'annotation-xml', 'img']) {
    const result = serializePage([withShadow(h(name), [h('p', {}, 'hidden')])])
    assert.equal(result.html.includes('shadowrootmode'), false, name)
    assert.equal(result.html.includes('hidden'), false, name)
    assert.deepEqual(result.losses, [{ code: 'element-dropped', detail: '#shadow-root (1)' }], name)
  }
})

test('a root on html or head is dropped; one on body is written', () => {
  const result = serializeFrame(
    frameRecord(),
    build(
      withShadow(h('html', {}, withShadow(h('head'), ['h']), withShadow(h('body'), ['b'])), ['x']),
    ),
    contextFor(),
  )
  assert.ok(
    result.html.endsWith('<body><template shadowrootmode="open">b</template></body></html>'),
  )
  assert.equal(result.html.includes('>x<'), false)
  assert.deepEqual(result.losses, [{ code: 'element-dropped', detail: '#shadow-root (2)' }])
})

test('a page template with a closed mode and an inner img onerror never reaches the output', () => {
  const result = serializePage([
    h('div', {}, h('template', { shadowrootmode: 'closed' }, h('img', { onerror: '1' }))),
  ])
  assert.equal(bodyHtml(result), '<div></div>')
  assert.equal(result.html.includes('closed'), false)
  assert.equal(result.html.includes('onerror'), false)
})

test('nested shadow roots are both written, and their trees nest through content', () => {
  const inner = withShadow(h('x-inner'), [h('b', {}, 'deep')])
  const result = serializePage([withShadow(h('x-outer'), [inner, 'tail'])])
  assert.equal(
    bodyHtml(result),
    '<x-outer><template shadowrootmode="open"><x-inner><template shadowrootmode="open"><b>deep</b></template></x-inner>tail</template></x-outer>',
  )
  const outerTemplate = firstBodyChild(result.tree.root).children[0]
  assert.ok(outerTemplate && typeof outerTemplate !== 'string' && 'content' in outerTemplate)
  const innerHost = outerTemplate.content?.[0]
  assert.ok(innerHost && typeof innerHost !== 'string' && 'children' in innerHost)
  const innerTemplate = innerHost.children[0]
  assert.ok(innerTemplate && typeof innerTemplate !== 'string' && 'content' in innerTemplate)
  assert.deepEqual(innerTemplate.content, [
    { namespace: 'html', name: 'b', attributes: [], children: ['deep'] },
  ])
  assert.equal(outerTemplate.content?.[1], 'tail')
})

test('shadow content follows the same rules as light content', () => {
  const result = serializePage([
    withShadow(h('div'), [
      h('script', {}, 'x'),
      h('a', { href: 'javascript:1', onclick: 'x' }, 'link'),
      h('pre', {}, '\nfirst'),
      h('title', {}, h('b')),
    ]),
  ])
  assert.equal(
    bodyHtml(result),
    '<div><template shadowrootmode="open"><a>link</a><pre>\n\nfirst</pre><title></title></template></div>',
  )
  assert.deepEqual(lossCodes(result), [
    'element-dropped-by-policy',
    'reference-dropped',
    'attribute-dropped-by-policy',
    'invalid-nesting-dropped',
  ])
})

test('a root deeper than the parser nests is refused', () => {
  let page = h('b', {}, 'x')
  for (let level = 0; level < 255; level += 1) page = withShadow(h('x-a'), [page])
  const html = h('html', {}, h('head'), h('body', {}, page))
  assert.throws(() => serializeFrame(frameRecord(), build(html), contextFor()), {
    code: 'INVALID_INPUT',
  })
})

test('malformed shadow records are refused', () => {
  const element = (id: number, parent: number, name: string) => ({
    op: 'element' as const,
    id,
    parent,
    namespace: 'html' as const,
    name,
    attributes: [],
  })
  const html = [element(1, 0, 'html'), element(2, 1, 'body'), element(3, 2, 'div')]
  const text = { op: 'text' as const, id: 4, parent: 3, text: 't' }
  const cases = [
    // A second root on one host.
    [
      ...html,
      { op: 'shadow' as const, id: 4, host: 3, mode: 'open' as const },
      { op: 'shadow' as const, id: 5, host: 3, mode: 'open' as const },
    ],
    // A host that is a text node, and one that is a shadow root.
    [...html, text, { op: 'shadow' as const, id: 5, host: 4, mode: 'open' as const }],
    [
      ...html,
      { op: 'shadow' as const, id: 4, host: 3, mode: 'open' as const },
      { op: 'shadow' as const, id: 5, host: 4, mode: 'open' as const },
    ],
  ]
  for (const ops of cases) {
    assert.throws(() => serializeFrame(frameRecord(), ops, contextFor()), { code: 'INVALID_INPUT' })
  }
})
