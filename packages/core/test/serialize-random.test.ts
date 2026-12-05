import assert from 'node:assert/strict'
import { test } from 'node:test'
import { type NodeOp, serializeFrame, type TreeElement, type TreeNode } from '../src/index.ts'
import { contextFor, frameRecord } from './helpers.ts'

function elementsOf(node: TreeNode): TreeElement[] {
  if (typeof node === 'string' || 'comment' in node) return []
  const nested = node.srcdoc ? elementsOf(node.srcdoc.root) : []
  return [node, ...[...node.children, ...(node.content ?? [])].flatMap(elementsOf), ...nested]
}

// A seeded generator of operation lists, hostile in names, attributes and addresses.
function seededRandom(seed: number): () => number {
  let state = seed
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 2 ** 32
  }
}

test('2,000 random operation lists give a tree with no script, style, handler or unlisted scheme', () => {
  const names = [
    'div',
    'p',
    'a',
    'SCRIPT',
    'script',
    'style',
    'xmp',
    'svg',
    'img',
    'title',
    'pre',
    'b',
    'meta',
    'iframe',
    'x-host',
  ]
  const attributeNames = [
    'onerror',
    'ONCLICK',
    'href',
    'src',
    'style',
    'id',
    'xlink:href',
    'srcset',
    'class',
  ]
  const values = [
    'javascript:1',
    'java\tscript:1',
    'https://a/',
    '#x',
    'data:text/html,x',
    'x.html',
    ' JAVASCRIPT:1',
    'mailto:a@b',
  ]
  const texts = ['a', '<script>', '\ud800', '\n', '&amp;', '\u0000']
  for (let round = 0; round < 2000; round += 1) {
    const random = seededRandom(round + 1)
    const pick = <T>(items: T[]): T => items[Math.floor(random() * items.length)] as T
    const ops: NodeOp[] = [
      { op: 'element', id: 1, parent: 0, namespace: 'html', name: 'html', attributes: [] },
    ]
    const parents = [1]
    // Elements that have no shadow root yet; a host has at most one.
    const hosts = [1]
    for (let id = 2; id < 2 + Math.floor(random() * 12); id += 1) {
      const parent = pick(parents)
      if (random() < 0.15 && hosts.length > 0) {
        const host = pick(hosts)
        hosts.splice(hosts.indexOf(host), 1)
        ops.push({ op: 'shadow', id, host, mode: pick(['open', 'closed'] as const) })
        parents.push(id)
        continue
      }
      if (random() < 0.3) {
        ops.push({ op: 'text', id, parent, text: pick(texts) })
        continue
      }
      const attributes = Array.from({ length: Math.floor(random() * 4) }, () => ({
        name: pick(attributeNames),
        value: pick(values),
      }))
      ops.push({ op: 'element', id, parent, namespace: 'html', name: pick(names), attributes })
      parents.push(id)
      hosts.push(id)
    }
    const tree = serializeFrame(frameRecord(), ops, contextFor()).tree
    for (const element of elementsOf(tree.root)) {
      assert.notEqual(element.name, 'script')
      assert.notEqual(element.name, 'style')
      if (element.name === 'iframe') {
        assert.deepEqual(
          element.attributes.filter(([name]) => name === 'sandbox'),
          [['sandbox', '']],
        )
      }
      for (const [name, value] of element.attributes) {
        assert.equal(name.startsWith('on'), false)
        assert.equal(/^[a-z][a-z0-9_.-]*$/.test(name), true)
        if (name === 'href')
          assert.match(value.replace(/[\t\n\r]/g, ''), /^(#|https?:|mailto:|tel:)/i)
      }
    }
  }
})
