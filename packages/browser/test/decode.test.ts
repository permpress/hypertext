import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { TreeDocument } from '@packmein/core'
import { decodeUtf8Strict, verifyWith } from '../src/verify.ts'

const INTENDED: TreeDocument = {
  doctypeName: 'html',
  compatMode: 'standards',
  extra: [],
  root: { namespace: 'html', name: 'html', attributes: [], children: [] },
}
const bytes = (...values: number[]) => Uint8Array.from(values)

test('valid UTF-8 decodes, multi-byte characters included', () => {
  assert.equal(decodeUtf8Strict(new TextEncoder().encode('Café 東京 😀')), 'Café 東京 😀')
})

test('an empty input decodes to an empty text', () => {
  assert.equal(decodeUtf8Strict(new Uint8Array()), '')
})

test('a UTF-16 byte order mark followed by text is refused', () => {
  assert.throws(() => decodeUtf8Strict(bytes(0xff, 0xfe, 0x3c, 0x00)), TypeError)
})

test('an overlong encoding is refused', () => {
  assert.throws(() => decodeUtf8Strict(bytes(0xc0, 0x80)), TypeError)
})

test('a lone continuation byte and a truncated sequence are refused', () => {
  assert.throws(() => decodeUtf8Strict(bytes(0x80)), TypeError)
  assert.throws(() => decodeUtf8Strict(bytes(0xe3, 0x81)), TypeError)
})

test('a UTF-8 byte order mark stays in the text, so a parse cannot ignore it', () => {
  assert.equal(decodeUtf8Strict(bytes(0xef, 0xbb, 0xbf, 0x61)), '﻿a')
})

test('a verifier reports encoding for bad bytes and never calls the parse', async () => {
  const verify = verifyWith(() => assert.fail('parsed bytes that are not UTF-8'))
  const result = await verify(bytes(0xff), INTENDED)
  assert.equal(result.ok, false)
  assert.equal(result.ok ? '' : result.reason, 'encoding')
})

test('a parse that throws is a refusal, never a pass', async () => {
  const verify = verifyWith(() => {
    throw new Error('Trusted Types')
  })
  await assert.rejects(verify(new TextEncoder().encode('<p>'), INTENDED), /Trusted Types/)
})
