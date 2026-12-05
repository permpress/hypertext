import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  classifyDifference,
  type RepairClass,
  repairLosses,
  repairOnce,
  type TreeDocument,
  type TreeElement,
  writeTree,
} from '../src/index.ts'
import { BODY, bodyOf, el, namesIn, page, shape } from './repair-helpers.ts'

function repaired(doc: TreeDocument, path: string, attempt = 0) {
  const result = repairOnce(doc, path, attempt)
  assert.ok(result, `no repair at ${path}`)
  return result
}

type Row = [name: string, doc: TreeDocument, path: string, expected: RepairClass | null]

const CLASSIFIED: Row[] = [
  ['p holding a div', page(el('p', ['t', el('div')])), `${BODY}/p[0]/div[1]`, 'p-closed-by-block'],
  ['p holding a p', page(el('p', [el('p')])), `${BODY}/p[0]/p[0]`, 'p-closed-by-block'],
  ['p holding a li', page(el('p', [el('li')])), `${BODY}/p[0]/li[0]`, 'p-closed-by-block'],
  ['p holding a table', page(el('p', [el('table')])), `${BODY}/p[0]/table[0]`, 'p-closed-by-block'],
  [
    'a block in a span in a p',
    page(el('p', [el('span', [el('div')])])),
    `${BODY}/p[0]/span[0]/div[0]`,
    'p-closed-by-block',
  ],
  [
    'a block in a p behind a button',
    page(el('p', [el('button', [el('div')])])),
    `${BODY}/p[0]/button[0]/div[0]`,
    null,
  ],
  [
    'a block in a p behind a td',
    page(el('p', [el('table', [el('tbody', [el('tr', [el('td', [el('div')])])])])])),
    `${BODY}/p[0]/table[0]/tbody[0]/tr[0]/td[0]/div[0]`,
    null,
  ],
  ['a span in a p', page(el('p', [el('span')])), `${BODY}/p[0]/span[0]`, null],
  ['a tr in a table', page(el('table', [el('tr')])), `${BODY}/table[0]/tr[0]`, 'table-part'],
  ['a td in a table', page(el('table', [el('td')])), `${BODY}/table[0]/td[0]`, 'table-part'],
  [
    'a th in a tbody',
    page(el('table', [el('tbody', [el('th')])])),
    `${BODY}/table[0]/tbody[0]/th[0]`,
    'table-part',
  ],
  [
    'a td in a tr',
    page(el('table', [el('tbody', [el('tr', [el('td')])])])),
    `${BODY}/table[0]/tbody[0]/tr[0]/td[0]`,
    null,
  ],
  [
    'a tr in a tbody',
    page(el('table', [el('tbody', [el('tr')])])),
    `${BODY}/table[0]/tbody[0]/tr[0]`,
    null,
  ],
  [
    'a td in a tbody that stands in a div',
    page(el('div', [el('tbody', [el('td')])])),
    `${BODY}/div[0]/tbody[0]/td[0]`,
    null,
  ],
  [
    'a tr in a tr',
    page(el('table', [el('tbody', [el('tr', [el('tr')])])])),
    `${BODY}/table[0]/tbody[0]/tr[0]/tr[0]`,
    null,
  ],
  [
    'a td in a td',
    page(el('table', [el('tbody', [el('tr', [el('td', [el('td')])])])])),
    `${BODY}/table[0]/tbody[0]/tr[0]/td[0]/td[0]`,
    null,
  ],
  ['a div in a table', page(el('table', [el('div')])), `${BODY}/table[0]`, null],
  ['an a in an a', page(el('a', [el('a')])), `${BODY}/a[0]/a[0]`, 'element-in-itself'],
  [
    'an a in a b in an a',
    page(el('a', [el('b', [el('a')])])),
    `${BODY}/a[0]/b[0]/a[0]`,
    'element-in-itself',
  ],
  [
    'an a in a td in an a',
    page(el('a', [el('table', [el('tbody', [el('tr', [el('td', [el('a')])])])])])),
    `${BODY}/a[0]/table[0]/tbody[0]/tr[0]/td[0]/a[0]`,
    null,
  ],
  [
    'a form in a form',
    page(el('form', [el('form')])),
    `${BODY}/form[0]/form[0]`,
    'element-in-itself',
  ],
  [
    'a form in a td in a form',
    page(el('form', [el('table', [el('tbody', [el('tr', [el('td', [el('form')])])])])])),
    `${BODY}/form[0]/table[0]/tbody[0]/tr[0]/td[0]/form[0]`,
    'element-in-itself',
  ],
  [
    'a button in a button',
    page(el('button', [el('button')])),
    `${BODY}/button[0]/button[0]`,
    'element-in-itself',
  ],
  [
    'a button in a span in a button',
    page(el('button', [el('span', [el('button')])])),
    `${BODY}/button[0]/span[0]/button[0]`,
    'element-in-itself',
  ],
  ['an h1 in an h2', page(el('h2', [el('h1')])), `${BODY}/h2[0]/h1[0]`, 'element-in-itself'],
  ['an h3 in an h3', page(el('h3', [el('h3')])), `${BODY}/h3[0]/h3[0]`, 'element-in-itself'],
  [
    'an h1 in a span in an h2',
    page(el('h2', [el('span', [el('h1')])])),
    `${BODY}/h2[0]/span[0]/h1[0]`,
    null,
  ],
  [
    'an li in an li',
    page(el('ul', [el('li', [el('li')])])),
    `${BODY}/ul[0]/li[0]/li[0]`,
    'element-in-itself',
  ],
  [
    'an li in a div in an li',
    page(el('ul', [el('li', [el('div', [el('li')])])])),
    `${BODY}/ul[0]/li[0]/div[0]/li[0]`,
    'element-in-itself',
  ],
  [
    'an li in a ul in an li',
    page(el('ul', [el('li', [el('ul', [el('li')])])])),
    `${BODY}/ul[0]/li[0]/ul[0]/li[0]`,
    null,
  ],
  [
    'a dd in a dd',
    page(el('dl', [el('dd', [el('dd')])])),
    `${BODY}/dl[0]/dd[0]/dd[0]`,
    'element-in-itself',
  ],
  [
    'a dd in a dt',
    page(el('dl', [el('dt', [el('dd')])])),
    `${BODY}/dl[0]/dt[0]/dd[0]`,
    'element-in-itself',
  ],
  [
    'a dt in a dd',
    page(el('dl', [el('dd', [el('dt')])])),
    `${BODY}/dl[0]/dd[0]/dt[0]`,
    'element-in-itself',
  ],
  [
    'a dt in a dt',
    page(el('dl', [el('dt', [el('dt')])])),
    `${BODY}/dl[0]/dt[0]/dt[0]`,
    'element-in-itself',
  ],
  [
    'an option in an option',
    page(el('select', [el('option', [el('option')])])),
    `${BODY}/select[0]/option[0]/option[0]`,
    'element-in-itself',
  ],
  [
    'an rt in an rt',
    page(el('ruby', [el('rt', [el('rt')])])),
    `${BODY}/ruby[0]/rt[0]/rt[0]`,
    'element-in-itself',
  ],
  ['an rp in an rt', page(el('ruby', [el('rt', [el('rp')])])), `${BODY}/ruby[0]/rt[0]/rp[0]`, null],
  ['a nobr in a nobr', page(el('nobr', [el('nobr')])), `${BODY}/nobr[0]/nobr[0]`, null],
  ['an input in a select', page(el('select', [el('input')])), `${BODY}/select[0]/input[0]`, null],
  ['a select in a select', page(el('select', [el('select')])), `${BODY}/select[0]/select[0]`, null],
  [
    'an optgroup in an option',
    page(el('select', [el('option', [el('optgroup')])])),
    `${BODY}/select[0]/option[0]/optgroup[0]`,
    null,
  ],
  ['a body in the body', page(el('body')), `${BODY}/body[0]`, null],
  [
    'a text with the defect after it',
    page(el('form', ['x', el('form', ['y']), 'z'])),
    `${BODY}/form[0]/#text[0]`,
    'element-in-itself',
  ],
  ['a text with no element after it', page(el('form', ['x'])), `${BODY}/form[0]/#text[0]`, null],
  [
    'a node the parser added after the last child',
    page(el('p', ['a', el('div')])),
    `${BODY}/p[0]/#missing[2]`,
    'p-closed-by-block',
  ],
  [
    'a defect below the node that the path names',
    page(el('a', [el('div', [el('a')])])),
    `${BODY}/a[0]/div[0]`,
    'element-in-itself',
  ],
]

for (const [name, doc, path, expected] of CLASSIFIED) {
  test(`${name}: ${expected ?? 'no class'}`, () => {
    assert.equal(classifyDifference(doc, path), expected)
  })
}

const NOT_ON_THE_TREE: [string, string][] = [
  ['no path', ''],
  ['a document path', '#document'],
  ['a path that ends in srcdoc', `${BODY}/iframe[0]/srcdoc`],
  ['a root of another name', 'body[0]'],
  ['a name that is not the node there', `${BODY}/div[0]/div[0]`],
  ['an index past the children', `${BODY}/p[9]`],
  ['a #missing step that names a node that exists', `${BODY}/#missing[0]`],
  ['a text step on an element', `${BODY}/#text[0]`],
  ['a path through text', `${BODY}/#text[0]/p[0]`],
  ['a step into content of an element with none', `${BODY}/p[0]/content/div[0]`],
  ['a srcdoc step on an element with no frame', `${BODY}/p[0]/srcdoc/html[0]`],
]

for (const [name, path] of NOT_ON_THE_TREE) {
  test(`${name} is no class and no repair`, () => {
    const doc = page(el('p', [el('div')]))
    assert.equal(classifyDifference(doc, path), null)
    assert.equal(repairOnce(doc, path, 0), null)
  })
}

test('a defect inside a template, which holds a shadow root, is no class', () => {
  const template = el('template', [], [['shadowrootmode', 'open']])
  template.content = [el('p', [el('div')])]
  const doc = page(el('div', [template]))
  assert.equal(classifyDifference(doc, `${BODY}/div[0]/template[0]/content/p[0]/div[0]`), null)
  assert.equal(classifyDifference(doc, `${BODY}/div[0]/template[0]/content/p[0]`), null)
})

test('a path that leaves a text node, a comment or a missing node as the last step does not throw', () => {
  const doc = page(el('p', ['x', { comment: 'c' }]))
  for (const path of [
    `${BODY}/p[0]/#comment[1]`,
    `${BODY}/p[0]/#text[0]`,
    `${BODY}/p[0]/#missing[2]`,
  ]) {
    assert.equal(classifyDifference(doc, path), null)
  }
})

// Recipes, tree in and tree out.

test('a p holding text, a div and text is split: the p closes before the div and a new p holds the rest', () => {
  const doc = page(el('p', ['before', el('div', ['in']), 'after'], [['class', 'c']]))
  const { doc: after, step } = repaired(doc, `${BODY}/p[0]/div[1]`)
  assert.equal(shape(bodyOf(after)), 'p("before") div("in") p("after")')
  assert.deepEqual(step, {
    class: 'p-closed-by-block',
    kind: 'split',
    names: ['p'],
    path: `${BODY}/p[0]/div[1]`,
  })
  assert.deepEqual((bodyOf(after)[2] as TreeElement).attributes, [['class', 'c']])
})

test('a p that ends with a div leaves no copy, and a p that starts with one leaves no first half', () => {
  const ending = repaired(page(el('p', ['x', el('div')])), `${BODY}/p[0]/div[1]`).doc
  assert.equal(shape(bodyOf(ending)), 'p("x") div()')
  const starting = repaired(page(el('p', [el('div'), 'x'])), `${BODY}/p[0]/div[0]`).doc
  assert.equal(shape(bodyOf(starting)), 'div() p("x")')
  const only = repaired(page(el('p', [el('div')])), `${BODY}/p[0]/div[0]`).doc
  assert.equal(shape(bodyOf(only)), 'div()')
})

test('the first half of a split keeps the id and the copy has none; every other attribute stays on both', () => {
  const attributes: [string, string][] = [
    ['id', 'one'],
    ['class', 'c'],
    ['name', 'n'],
  ]
  const both = repaired(page(el('p', ['a', el('div'), 'b'], attributes)), `${BODY}/p[0]/div[1]`).doc
  const [first, , second] = bodyOf(both) as TreeElement[]
  assert.deepEqual(first?.attributes, attributes)
  assert.deepEqual(second?.attributes, [
    ['class', 'c'],
    ['name', 'n'],
  ])
  const emptyFirst = repaired(
    page(el('p', [el('div'), 'b'], attributes)),
    `${BODY}/p[0]/div[0]`,
  ).doc
  assert.deepEqual((bodyOf(emptyFirst)[0] as TreeElement).attributes, attributes)
  assert.deepEqual((bodyOf(emptyFirst)[2] as TreeElement).attributes, [
    ['class', 'c'],
    ['name', 'n'],
  ])
})

test('a block deep in inline elements is lifted one parent at a time', () => {
  let doc = page(el('p', [el('span', ['a', el('div'), 'b'])]))
  doc = repaired(doc, `${BODY}/p[0]/span[0]/div[1]`).doc
  assert.equal(shape(bodyOf(doc)), 'p(span("a") div() span("b"))')
  doc = repaired(doc, `${BODY}/p[0]/div[1]`).doc
  assert.equal(shape(bodyOf(doc)), 'p(span("a")) div() p(span("b"))')
})

test('an a in an a is split, then retagged to span if the split did not help', () => {
  const doc = page(el('a', ['x', el('a', ['y']), 'z'], [['href', '#1']]))
  const path = `${BODY}/a[0]/a[1]`
  assert.equal(shape(bodyOf(repaired(doc, path).doc)), 'a("x") a("y") a("z")')
  const retagged = repaired(doc, path, 1)
  assert.equal(shape(bodyOf(retagged.doc)), 'a("x" span("y") "z")')
  assert.deepEqual(retagged.step.names, ['a', 'span'])
  assert.equal(retagged.step.kind, 'retag')
  assert.equal(repairOnce(doc, path, 2), null)
})

test('a retag to span drops href, which a span may not hold, and keeps every other attribute', () => {
  const inner = el(
    'a',
    ['y'],
    [
      ['title', 't'],
      ['href', 'https://example.test/'],
      ['class', 'c'],
    ],
  )
  const doc = page(el('a', [inner]))
  const { doc: after, step } = repaired(doc, `${BODY}/a[0]/a[0]`, 1)
  const span = (bodyOf(after)[0] as TreeElement).children[0] as TreeElement
  assert.equal(span.name, 'span')
  assert.deepEqual(span.attributes, [
    ['title', 't'],
    ['class', 'c'],
  ])
  assert.equal(step.droppedHref, true)
  assert.deepEqual(
    repairLosses([step]).map((loss) => loss.code),
    ['nesting-repaired', 'reference-dropped'],
  )
})

test('a retag of a node with no href reports no dropped address', () => {
  const doc = page(el('form', [el('form', ['y'])]))
  const { step } = repaired(doc, `${BODY}/form[0]/form[0]`, 1)
  assert.equal(step.kind, 'retag')
  assert.equal(step.droppedHref, undefined)
  assert.deepEqual(
    repairLosses([step]).map((loss) => loss.code),
    ['nesting-repaired'],
  )
})

test('a form in a td cannot be split there, so it is retagged at the first try', () => {
  const inner = el('form', [el('input')])
  const doc = page(el('form', [el('table', [el('tbody', [el('tr', [el('td', [inner])])])])]))
  const path = `${BODY}/form[0]/table[0]/tbody[0]/tr[0]/td[0]/form[0]`
  const { doc: after, step } = repaired(doc, path)
  assert.equal(step.kind, 'retag')
  assert.equal(repairOnce(doc, path, 1), null)
  assert.match(writeTree(after), /<td><span><input><\/span><\/td>/)
})

test('a tr in a table is wrapped in a tbody and a td in a table in a tr, then in a tbody', () => {
  let doc = page(el('table', [el('td', ['x'])]))
  const first = repaired(doc, `${BODY}/table[0]/td[0]`)
  assert.deepEqual([first.step.kind, first.step.names], ['wrap', ['td', 'tr']])
  doc = first.doc
  const second = repaired(doc, `${BODY}/table[0]/tr[0]`)
  assert.deepEqual(second.step.names, ['tr', 'tbody'])
  assert.equal(
    writeTree(second.doc),
    '<!doctype html><html><head></head><body><table><tbody><tr><td>x</td></tr></tbody></table></body></html>',
  )
  assert.equal(repairOnce(doc, `${BODY}/table[0]/tr[0]`, 1), null)
})

test('a repair never changes the tree it was given', () => {
  const doc = page(el('p', ['a', el('div', ['d']), 'b'], [['id', 'i']]))
  const before = structuredClone(doc)
  repaired(doc, `${BODY}/p[0]/div[1]`)
  assert.deepEqual(doc, before)
})

test('a repair adds no element name beyond span, tbody, tr and the parent it splits, and no attribute', () => {
  const names = new Set(['p', 'div', 'a', 'form', 'li', 'ul', 'table', 'td', 'b', 'h1', 'h2'])
  const doc = page(
    el('p', [el('div'), el('b', [el('a', [el('a')])])]),
    el('table', [el('td')]),
    el('ul', [el('li', [el('li')])]),
  )
  const paths = [`${BODY}/p[0]/div[0]`, `${BODY}/table[1]/td[0]`, `${BODY}/ul[2]/li[0]/li[0]`]
  for (const path of paths) {
    for (const attempt of [0, 1]) {
      const result = repairOnce(doc, path, attempt)
      if (!result) continue
      for (const name of namesIn(bodyOf(result.doc))) {
        assert.ok(names.has(name) || ['span', 'tbody', 'tr'].includes(name), name)
      }
      assert.equal(JSON.stringify(result.doc).includes('"attributes":[["'), false)
    }
  }
})

test('the text of a repaired tree stays the same, in order, for every class', () => {
  const textOf = (nodes: readonly unknown[]): string =>
    nodes
      .map((node) =>
        typeof node === 'string' ? node : textOf((node as TreeElement).children ?? []),
      )
      .join('|')
  const rows: [TreeDocument, string, number][] = [
    [page(el('p', ['1', el('div', ['2']), '3'])), `${BODY}/p[0]/div[1]`, 0],
    [page(el('a', ['1', el('a', ['2']), '3'])), `${BODY}/a[0]/a[1]`, 0],
    [page(el('a', ['1', el('a', ['2']), '3'])), `${BODY}/a[0]/a[1]`, 1],
    [page(el('table', [el('td', ['1'])])), `${BODY}/table[0]/td[0]`, 0],
  ]
  for (const [doc, path, attempt] of rows) {
    assert.equal(textOf(bodyOf(repaired(doc, path, attempt).doc)), textOf(bodyOf(doc)))
  }
})

// Frames.

function frameWith(inner: TreeDocument): TreeElement {
  const frame = el(
    'iframe',
    [],
    [
      ['sandbox', ''],
      ['srcdoc', writeTree(inner)],
    ],
  )
  frame.srcdoc = inner
  return frame
}

test('a repair inside a frame edits the nested document and writes its srcdoc attribute again', () => {
  const inner = page(el('p', ['a', el('div'), 'b']))
  const doc = page(frameWith(inner))
  const path = `${BODY}/iframe[0]/srcdoc/${BODY}/p[0]/div[1]`
  const { doc: after } = repaired(doc, path)
  const frame = bodyOf(after)[0] as TreeElement
  const nested = frame.srcdoc as TreeDocument
  assert.equal(shape(bodyOf(nested)), 'p("a") div() p("b")')
  assert.equal(frame.attributes.find(([name]) => name === 'srcdoc')?.[1], writeTree(nested))
  assert.equal(writeTree(after).includes('&lt;p&gt;a&lt;/p&gt;&lt;div&gt;'), true)
  assert.equal(shape(bodyOf(inner)), 'p("a" div() "b")')
})

test('a repair in a frame in a frame writes both srcdoc attributes again, and the sibling frame stays', () => {
  const innermost = page(el('p', [el('div')]))
  const middle = page(frameWith(innermost))
  const sibling = frameWith(page(el('b')))
  const doc = page(frameWith(middle), sibling)
  const path = `${BODY}/iframe[0]/srcdoc/${BODY}/iframe[0]/srcdoc/${BODY}/p[0]/div[0]`
  const { doc: after } = repaired(doc, path)
  const outer = bodyOf(after)[0] as TreeElement
  const middleAfter = outer.srcdoc as TreeDocument
  const inner = bodyOf(middleAfter)[0] as TreeElement
  assert.equal(shape(bodyOf(inner.srcdoc as TreeDocument)), 'div()')
  assert.equal(
    inner.attributes.find(([name]) => name === 'srcdoc')?.[1],
    writeTree(inner.srcdoc as TreeDocument),
  )
  assert.equal(outer.attributes.find(([name]) => name === 'srcdoc')?.[1], writeTree(middleAfter))
  assert.equal(bodyOf(after)[1], sibling)
})

test('the html of a frame cannot be split, so a defect there at the root is no repair', () => {
  const doc = page(frameWith(page()))
  assert.equal(repairOnce(doc, `${BODY}/iframe[0]/srcdoc/html[0]`, 0), null)
})

test('a parent that is void, holds a resource or is raw text is never split, so nothing is deleted with it', () => {
  for (const name of ['img', 'input', 'video', 'audio', 'iframe', 'textarea']) {
    const doc = page(el('p', [el(name, [el('div')])]))
    const path = `${BODY}/p[0]/${name}[0]/div[0]`
    assert.equal(repairOnce(doc, path, 0), null, name)
  }
  const retagOnly = repairOnce(page(el('a', [el('img', [el('a')])])), `${BODY}/a[0]/img[0]/a[0]`, 0)
  assert.equal(retagOnly?.step.kind, 'retag')
})

test('an only child that closes its parent leaves the parent, with its attributes, in front of it', () => {
  const link = el(
    'a',
    [el('a', ['y'])],
    [
      ['href', '#t'],
      ['id', 't'],
    ],
  )
  const { doc } = repaired(page(link), `${BODY}/a[0]/a[0]`)
  assert.equal(writeTree(doc).includes('<a href="#t" id="t"></a><a>y</a>'), true)
})

test('an empty first half stays only when it carries an id, so no empty bullet or option is left', () => {
  const withoutId = repaired(
    page(el('ul', [el('li', [el('li', ['b'])])])),
    `${BODY}/ul[0]/li[0]/li[0]`,
  ).doc
  assert.equal(shape(bodyOf(withoutId)), 'ul(li("b"))')
  const withId = repaired(
    page(el('ul', [el('li', [el('li', ['b'])], [['id', 'k']])])),
    `${BODY}/ul[0]/li[0]/li[0]`,
  ).doc
  assert.equal(shape(bodyOf(withId)), 'ul(li() li("b"))')
})

test("a shadow host is not split, because its light children would leave the shadow root's slots", () => {
  const root = el('template', [], [['shadowrootmode', 'open']])
  root.content = [el('slot')]
  const doc = page(el('p', [root, 'light', el('div', ['d'])]))
  assert.equal(repairOnce(doc, `${BODY}/p[0]/div[2]`, 0), null)
})
