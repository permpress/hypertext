import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PackmeinError } from '../src/index.ts'
import { checkTokens } from '../src/skeleton.ts'
import { contextFor, h, loadedResource, serializePage } from './helpers.ts'

function serialized() {
  const context = contextFor(loadedResource('a', 'image/png'), loadedResource('b', 'image/jpeg'))
  const page = serializePage(
    [
      h('img', { src: { resource: 'a' }, alt: 'pic' }),
      h('p', {}, 'text'),
      h('img', { src: { resource: 'b' } }),
    ],
    { context },
  )
  const [first, second] = page.uses
  assert.ok(first && second)
  return { html: page.html, uses: page.uses, first, second }
}

function assertRefused(html: string, uses = serialized().uses): void {
  assert.throws(
    () => checkTokens(html, 'tok', uses),
    (error) => error instanceof PackmeinError && error.code === 'UNSAFE_OUTPUT',
  )
}

test('checkTokens accepts what the serializer wrote and lists the tokens by position', () => {
  const { html, uses, first, second } = serialized()
  const sites = checkTokens(html, 'tok', [...uses].reverse())
  assert.deepEqual(
    sites.map((site) => site.use.token),
    [first.token, second.token],
  )
  assert.equal(html.slice(sites[0]?.at, (sites[0]?.at ?? 0) + first.token.length), first.token)
})

test('checkTokens refuses a token that was deleted, doubled, or joined by an unknown one', () => {
  const { html, first, second } = serialized()
  assertRefused(html.replace(first.token, 'gone'))
  assertRefused(html.replace(second.token, first.token))
  assertRefused(html.replace('<p>text</p>', `<p>${first.token}</p>`))
  assertRefused(html.replace('<p>text</p>', '<p>tok00000099</p>'))
})

// A token inside a style element's text that copies the lead and the quote passes this check; the
// verifier's exact tree match refuses it, because the serializer put the token in an attribute.
test('checkTokens refuses a token moved to alt, text or an attribute name', () => {
  const { html, first } = serialized()
  const lacking = html.replace(first.token, '')
  assertRefused(lacking.replace('alt="pic"', `alt="${first.token}"`))
  assertRefused(lacking.replace('<p>text</p>', `<p>data:image/png;base64,${first.token}</p>`))
  assertRefused(lacking.replace('alt="pic"', `${first.token}="pic"`))
})

test('checkTokens refuses two tokens swapped and a changed media type in the address', () => {
  const { html, first, second } = serialized()
  const swapped = html
    .replace(first.token, 'X')
    .replace(second.token, first.token)
    .replace('X', second.token)
  assertRefused(swapped)
  assertRefused(html.replace('data:image/png;base64,', 'data:image/svg+xml;base64,'))
  assertRefused(html.replace(`data:image/png;base64,${first.token}`, first.token))
})

test('checkTokens refuses characters after a token other than a quote or an ampersand', () => {
  const { html, first } = serialized()
  for (const tail of [' onerror=x()"', "'", '/', '>', ')', 'x"']) {
    assertRefused(html.replace(`${first.token}"`, `${first.token}${tail}`))
  }
  assertRefused(html.replace(`${first.token}"`, `${first.token}`))
  assertRefused(html.replace(`${first.token}"`, `${first.token}&lt;`))
  assertRefused(html.replace(`${first.token}"`, `${first.token}&`))
  assertRefused(html.replace(`${first.token}"`, `${first.token}&quot`))
})

test('checkTokens accepts a token whose quote is escaped inside srcdoc', () => {
  const { html, first } = serialized()
  const nested = html.replace(`${first.token}"`, `${first.token}&quot;`)
  assert.equal(checkTokens(nested, 'tok', serialized().uses).length, 2)
  const deeper = html.replace(`${first.token}"`, `${first.token}&amp;amp;quot;`)
  assert.equal(checkTokens(deeper, 'tok', serialized().uses).length, 2)
})

test('checkTokens refuses a prefix that appears without a use', () => {
  const { html } = serialized()
  assertRefused(html.replace('<p>text</p>', '<p>tok</p>'))
  assertRefused(html, [])
})
