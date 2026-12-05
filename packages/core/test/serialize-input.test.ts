import assert from 'node:assert/strict'
import { test } from 'node:test'
import { type NodeOp, RECORD_LIMITS, serializeFrame } from '../src/index.ts'
import {
  bodyHtml,
  build,
  contextFor,
  frameRecord,
  h,
  loadedResource,
  lossCodes,
  serializePage,
  serializeRoot,
} from './helpers.ts'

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

test('a getter that changes its answer cannot get a handler or a refresh past the checks', () => {
  const flipping = (first: string, later: string) => {
    let reads = 0
    return {
      get name() {
        reads += 1
        return reads <= 1 ? first : later
      },
      value: 'alert(1)',
    }
  }
  const html = { op: 'element', id: 1, parent: 0, namespace: 'html', name: 'html', attributes: [] }
  const withAttribute = (name: string, attribute: object) => [
    html,
    { op: 'element', id: 2, parent: 1, namespace: 'html', name, attributes: [attribute] },
  ]
  for (const ops of [
    withAttribute('p', flipping('title', 'onclick')),
    withAttribute('meta', flipping('itemprop', 'http-equiv')),
  ]) {
    const result = serializeFrame(frameRecord(), ops as unknown as NodeOp[], contextFor())
    assert.equal(
      /onclick|http-equiv="refresh"/.test(result.html.slice(result.html.indexOf('<body'))),
      false,
    )
  }
})

test('operations that are not a list, a sparse list of attributes and a media type that is not text are refused', () => {
  const html = { op: 'element', id: 1, parent: 0, namespace: 'html', name: 'html', attributes: [] }
  assert.throws(() => serializeFrame(frameRecord(), 'x' as unknown as NodeOp[], contextFor()), {
    code: 'INVALID_INPUT',
  })
  const sparse: unknown[] = []
  sparse.length = 2
  const ops = [html, { ...html, id: 2, parent: 1, attributes: sparse }] as unknown as NodeOp[]
  assert.throws(() => serializeFrame(frameRecord(), ops, contextFor()), { code: 'INVALID_INPUT' })

  const odd = { ...loadedResource('r1'), mediaType: 5 as unknown as string }
  const result = serializePage([h('img', { src: { resource: 'r1' } })], {
    context: contextFor(odd),
  })
  assert.deepEqual(lossCodes(result), ['media-type-refused'])
})

test('a frame that writes more than its budget is refused', () => {
  const context = { ...contextFor(), maxSkeletonLength: 500 }
  assert.throws(() => serializePage([h('p', {}, 'x'.repeat(1000))], { context }), {
    code: 'INVALID_INPUT',
  })
})

test('a token counter that repeats is refused', () => {
  const context = { ...contextFor(loadedResource('r1', 'image/png')), nextToken: () => '00000000' }
  const page = [h('img', { src: { resource: 'r1' } }), h('img', { src: { resource: 'r1' } })]
  assert.throws(() => serializePage(page, { context }), { code: 'INVALID_INPUT' })
})
