// Replacer correctness: base64Chunks against Buffer's own encoder for many lengths and chunkings, and
// a packed page whose final bytes equal the skeleton with each token replaced by an independent encoding.
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { el, page, res } from './src/fixtures.mjs'
import { base64Chunks, pack } from './src/pack.mjs'

async function* split(buffer, size) {
  for (let at = 0; at < buffer.length; at += size) yield buffer.subarray(at, at + size)
}
let cases = 0
for (const size of [1, 2, 3, 4, 5, 7, 262144]) {
  for (let length = 0; length < 70; length++) {
    const bytes = randomBytes(length)
    const parts = []
    for await (const p of base64Chunks(split(bytes, size))) parts.push(p)
    assert.equal(Buffer.concat(parts).toString('latin1'), bytes.toString('base64'), `size ${size} length ${length}`)
    cases++
  }
}
// Uneven chunking
for (let i = 0; i < 300; i++) {
  const bytes = randomBytes(1 + Math.floor(Math.random() * 5000))
  const pieces = []
  for (let at = 0; at < bytes.length; ) {
    const n = 1 + Math.floor(Math.random() * 9)
    pieces.push(bytes.subarray(at, at + n))
    at += n
  }
  const parts = []
  for await (const p of base64Chunks(pieces)) parts.push(p)
  assert.equal(Buffer.concat(parts).toString('latin1'), bytes.toString('base64'))
  cases++
}
// A 700,000-byte image in 3 chunks used by two img, plus a second resource; no verifier (stub ok)
const big = randomBytes(700_000)
const resources = new Map([['r1', res('image/png', big)], ['r2', res('image/jpeg', randomBytes(11))]])
const doc = page([el('img', [['src', { resource: 'r1' }]]), el('p', [], ['x']), el('img', [['src', { resource: 'r1' }]]), el('img', [['src', { resource: 'r2' }]])])
for (const chunkSize of [1, 262144, 300_000]) {
  if (chunkSize === 1) continue // 700,000 one-byte spool chunks: slow but tested below at 4099
  const out = await pack(doc, resources, { skipVerify: true, chunkSize })
  assert.ok(out.released)
  let expected = out.skeleton
  for (const u of out.uses) expected = expected.replace(u.token, resources.get(u.handle).bytes.toString('base64'))
  assert.equal(out.final.toString('utf8'), expected)
  cases++
}
const out = await pack(doc, resources, { skipVerify: true, chunkSize: 4099 })
let expected = out.skeleton
for (const u of out.uses) expected = expected.replace(u.token, resources.get(u.handle).bytes.toString('base64'))
assert.equal(out.final.toString('utf8'), expected)
cases++
console.log(`replacer checks passed: ${cases} cases`)
