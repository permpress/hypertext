// Synthetic page as a lazy record stream. Throwaway format:
//   {t:'ops', ops}            node operations in document order, batched
//   {t:'res', h, mime}        resource opens
//   {t:'data', h, bin}        resource bytes, at most CHUNK each
//   {t:'end', h}              resource closes
// Ops: ['o', tag, attrs] | ['x', text] | ['c'] | ['css', text] | ['cssref', h]
// An attribute value is a string or {r: handle}.
import { Buffer } from 'node:buffer'

export const CHUNK = 256 * 1024
const BATCH = 500

function block() {
  const b = Buffer.allocUnsafe(CHUNK)
  let s = 0x2545f491
  for (let i = 0; i < CHUNK; i += 4) {
    s ^= s << 13; s ^= s >>> 17; s ^= s << 5
    b.writeInt32LE(s | 0, i)
  }
  return b
}

// spec: {nodes, assets, assetBytes, cssAssetBytes, ascii}
export async function* records(spec) {
  const { nodes = 1000, assets = 0, assetBytes = 0, cssAssetBytes = 0, ascii = false } = spec
  // One character outside Latin-1 makes V8 store the whole parser input as UTF-16.
  const quote = ascii ? "'" : '\u2019'
  const random = block()
  let ops = []
  let handle = 0
  const resources = []
  const take = (mime, bytes) => { resources.push({ h: ++handle, mime, bytes }); return handle }
  const push = (op) => { ops.push(op) }
  push(['o', 'html', [['lang', 'en']]]); push(['o', 'head', []])
  push(['o', 'title', []]); push(['x', `Synthetic <page> & test${quote}s`]); push(['c'])
  push(['o', 'style', []])
  push(['css', 'body{font:14px sans-serif}.row{margin:2px}\n'])
  if (cssAssetBytes) {
    const h = take('font/woff2', cssAssetBytes)
    push(['css', '@font-face{font-family:x;src:url("']); push(['cssref', h]); push(['css', '")}\n'])
  }
  push(['c']); push(['c']); push(['o', 'body', []])
  for (let i = 0; i < assets; i++) {
    const h = take('image/png', assetBytes)
    push(['o', 'img', [['alt', `asset ${i}`], ['src', { r: h }]]]); push(['c'])
  }
  // Each row is 4 elements and 3 text nodes.
  for (let i = 0; i < Math.ceil(nodes / 7); i++) {
    push(['o', 'div', [['class', 'row r' + (i % 20)], ['id', 'n' + i]]])
    push(['o', 'p', []]); push(['x', `Row ${i}: the quick brown fox & the lazy dog${quote}s.`]); push(['c'])
    push(['o', 'span', [['class', 'tag']]]); push(['x', 'label ' + i]); push(['c'])
    push(['o', 'a', [['href', 'https://example.org/item/' + i]]]); push(['x', 'more']); push(['c'])
    push(['c'])
    if (ops.length >= BATCH) { yield { t: 'ops', ops }; ops = [] }
  }
  push(['c']); push(['c'])
  yield { t: 'ops', ops }
  // Resources arrive after the nodes that use them, as asynchronous fetches would.
  for (const r of resources) {
    yield { t: 'res', h: r.h, mime: r.mime }
    for (let left = r.bytes; left > 0; left -= CHUNK) {
      // A fresh copy, so a consumer that keeps chunks pays for them.
      yield { t: 'data', h: r.h, bin: Buffer.from(random.subarray(0, Math.min(left, CHUNK))) }
    }
    yield { t: 'end', h: r.h }
  }
}
