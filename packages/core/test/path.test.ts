import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parsePath } from '../src/index.ts'

test('a path of element, text and comment steps is read with each index', () => {
  assert.deepEqual(parsePath('html[0]/body[1]/p[0]/#text[2]/#comment[10]'), [
    { name: 'html', index: 0 },
    { name: 'body', index: 1 },
    { name: 'p', index: 0 },
    { name: '#text', index: 2 },
    { name: '#comment', index: 10 },
  ])
})

test('srcdoc, content and #document are steps without an index', () => {
  assert.deepEqual(
    parsePath('html[0]/body[1]/iframe[0]/srcdoc/html[0]/body[1]/template[0]/content/b[0]'),
    [
      { name: 'html', index: 0 },
      { name: 'body', index: 1 },
      { name: 'iframe', index: 0 },
      'srcdoc',
      { name: 'html', index: 0 },
      { name: 'body', index: 1 },
      { name: 'template', index: 0 },
      'content',
      { name: 'b', index: 0 },
    ],
  )
  assert.deepEqual(parsePath('#document'), ['#document'])
  assert.deepEqual(parsePath('html[0]/body[1]/iframe[0]/srcdoc/#document'), [
    { name: 'html', index: 0 },
    { name: 'body', index: 1 },
    { name: 'iframe', index: 0 },
    'srcdoc',
    '#document',
  ])
})

test('a step for a node that the parser added is #missing with the index it would have', () => {
  assert.deepEqual(parsePath('html[0]/body[1]/#missing[3]'), [
    { name: 'html', index: 0 },
    { name: 'body', index: 1 },
    { name: '#missing', index: 3 },
  ])
})

const NOT_PATHS: [string, unknown][] = [
  ['an empty string', ''],
  ['a number', 7],
  ['null', null],
  ['an object', { toString: () => 'html[0]' }],
  ['a step without an index', 'html[0]/body'],
  ['a negative index', 'html[0]/body[-1]'],
  ['an index with a leading zero', 'html[0]/body[01]'],
  ['a fractional index', 'html[0]/body[1.5]'],
  ['an index with a sign', 'html[0]/body[+1]'],
  ['an index over fifteen digits', 'html[0]/body[1234567890123456]'],
  ['an empty step', 'html[0]//body[1]'],
  ['a trailing slash', 'html[0]/'],
  ['a name with brackets', 'html[0]/a[b][1]'],
  ['text after the index', 'html[0]/body[1]x'],
  ['a newline in the index', 'html[0]/body[1\n]'],
  ['a wrong case of srcdoc', 'html[0]/SRCDOC'],
]

for (const [name, path] of NOT_PATHS) {
  test(`${name} is not a path`, () => {
    assert.equal(parsePath(path), null)
  })
}

test('a path of more than 4,096 steps is refused, and one of 4,096 is read', () => {
  const steps = (count: number) => Array.from({ length: count }, () => 'div[0]').join('/')
  assert.equal(parsePath(steps(4097)), null)
  assert.equal(parsePath(steps(4096))?.length, 4096)
})
