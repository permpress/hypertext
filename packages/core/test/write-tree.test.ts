import assert from 'node:assert/strict'
import { test } from 'node:test'
import { type TreeDocument, type TreeElement, type TreeNode, writeTree } from '../src/index.ts'

function element(
  name: string,
  children: TreeNode[] = [],
  attributes: [string, string][] = [],
): TreeElement {
  return { namespace: 'html', name, attributes, children }
}

function documentOf(root: TreeElement, extra: TreeNode[] = []): TreeDocument {
  return { doctypeName: 'html', compatMode: 'standards', extra, root }
}

test('a document is the doctype and the root with its children', () => {
  const tree = documentOf(element('html', [element('body', ['x'])]))
  assert.equal(writeTree(tree), '<!doctype html><html><body>x</body></html>')
})

test('text and attribute values are escaped, and attributes keep their order', () => {
  const link = element(
    'a',
    ['a<b&c>\r'],
    [
      ['href', '#q"r'],
      ['title', '<&>'],
    ],
  )
  assert.equal(
    writeTree(documentOf(link)),
    '<!doctype html><a href="#q&quot;r" title="&lt;&amp;&gt;">a&lt;b&amp;c&gt;&#13;</a>',
  )
})

test('a void element has no end tag', () => {
  const tree = documentOf(element('p', [element('br'), element('img', [], [['alt', 'x']])]))
  assert.equal(writeTree(tree), '<!doctype html><p><br><img alt="x"></p>')
})

for (const name of ['pre', 'textarea', 'listing']) {
  test(`${name} gets an extra newline only before a first text that starts with one`, () => {
    assert.equal(
      writeTree(documentOf(element(name, ['\nx']))),
      `<!doctype html><${name}>\n\nx</${name}>`,
    )
    assert.equal(
      writeTree(documentOf(element(name, ['x\n']))),
      `<!doctype html><${name}>x\n</${name}>`,
    )
    assert.equal(
      writeTree(documentOf(element(name, [element('b'), '\nx']))),
      `<!doctype html><${name}><b></b>\nx</${name}>`,
    )
  })
}

test('template content is written in place of the children', () => {
  const template = element('template', [], [['shadowrootmode', 'open']])
  template.content = [element('b', ['in'])]
  assert.equal(
    writeTree(documentOf(element('div', [template]))),
    '<!doctype html><div><template shadowrootmode="open"><b>in</b></template></div>',
  )
})

test('a frame is written as its srcdoc attribute and not from the nested tree', () => {
  const frame = element('iframe', [], [['srcdoc', '<p>"hi"</p>']])
  frame.srcdoc = documentOf(element('html', [element('b')]))
  assert.equal(
    writeTree(documentOf(frame)),
    '<!doctype html><iframe srcdoc="&lt;p&gt;&quot;hi&quot;&lt;/p&gt;"></iframe>',
  )
})

test('a comment and a document without a doctype are written as they are', () => {
  const tree: TreeDocument = {
    doctypeName: null,
    compatMode: 'quirks',
    extra: [{ comment: ' end ' }],
    root: element('html', [{ comment: 'x' }]),
  }
  assert.equal(writeTree(tree), '<html><!--x--></html><!-- end -->')
})
