// One step of the memory experiment, run in its own process: node src/measure.mjs <step> <shape>
// Steps: prepare (not measured), pack (write the skeleton), check, insert, verify, all (check, insert, verify).
// Shapes follow the large-page-memory experiment: output size in MiB for "single" and "many" pages,
// node counts, and one large token.
import { createWriteStream, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { once } from 'node:events'
import { join } from 'node:path'
import { checkSkeleton } from './checker.mjs'
import { PREFIX } from './form.mjs'
import { verifyInsertion, writeFinal } from './insertion.mjs'

const MiB = 1048576
const NONCE = 'abcdefabcdefabcdefabcdefabcdefab'
const root = process.env.E7_SPOOL ?? '/private/tmp/claude-501/e7/spool'

export function shapeSpec(shape) {
  const [kind, size] = shape.split('-')
  const n = Number(size)
  const raw = Math.floor(n * MiB * 0.75)
  if (kind === 'single') return { nodes: 10000, assets: 1, assetBytes: raw }
  if (kind === 'many') return { nodes: 10000, assets: Math.round(raw / (100 * 1024)), assetBytes: 100 * 1024 }
  if (kind === 'nodes') return { nodes: n }
  if (kind === 'text') return { nodes: 0, textBytes: n * MiB }
  if (kind === 'css') return { nodes: 0, cssBytes: n * MiB }
  throw new Error(`unknown shape ${shape}`)
}

const row = (i) =>
  `<div id="n${i}" class="row r${i % 20}"><p>Row ${i}: the quick brown fox &amp; the lazy dog’s.</p><span class="tag">label ${i}</span><a href="https://example.org/item/${i}">more</a></div>`

async function writeParts(path, parts) {
  const out = createWriteStream(path)
  let batch = ''
  for (const part of parts) {
    batch += part
    if (batch.length > 1 << 16) {
      if (!out.write(batch)) await once(out, 'drain')
      batch = ''
    }
  }
  out.end(batch)
  await once(out, 'finish')
}

/** The skeleton as a stream of strings: what a packer writes before any encoded byte is inserted. */
function* skeletonParts({ nodes = 0, assets = 0, textBytes = 0, cssBytes = 0 }) {
  yield PREFIX
  yield `<title>Synthetic page</title>`
  yield '<style>'
  yield 'body{font-family:sans-serif}.row{margin:2px}'
  if (cssBytes) for (let n = 0; n < cssBytes; n += 26) yield 'p{margin:0 4px;color:#333}'
  yield '</style></head><body>'
  for (let i = 0; i < assets; i++) yield `<img src="data:image/png;base64,PM-${NONCE}-${i}" alt="asset ${i}">`
  for (let i = 0; i < Math.ceil(nodes / 7); i++) yield row(i)
  if (textBytes) {
    yield '<p>'
    for (let n = 0; n < textBytes; n += 28) yield 'lorem ipsum dolor sit amet. '
    yield '</p>'
  }
  yield '</body></html>'
}

function writeResources(dir, { assets = 0, assetBytes = 0 }) {
  const block = Buffer.alloc(256 * 1024)
  let s = 0x2545f491
  for (let i = 0; i < block.length; i += 4) {
    s ^= s << 13; s ^= s >>> 17; s ^= s << 5
    block.writeInt32LE(s | 0, i)
  }
  const resources = {}
  for (let i = 0; i < assets; i++) {
    const path = join(dir, `r${i}`)
    const out = []
    block.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    for (let left = assetBytes; left > 0; left -= block.length) out.push(Buffer.from(block.subarray(0, Math.min(left, block.length))))
    writeFileSync(path, Buffer.concat(out))
    resources[`r${i}`] = { path, mime: 'image/png', length: assetBytes }
  }
  return resources
}

const manifestOf = (assets) => ({ nonce: NONCE, slots: Array.from({ length: assets }, (_, i) => ({ mime: 'image/png', resource: `r${i}` })) })

async function main() {
  const [step, shape = 'nodes-10000'] = process.argv.slice(2)
  const spec = shapeSpec(shape)
  const dir = join(root, shape)
  mkdirSync(dir, { recursive: true })
  const skeletonPath = join(dir, 'skeleton.html')
  const resourcesPath = join(dir, 'resources.json')
  if (step === 'prepare') {
    // Resources are spooled by the same call that writes the skeleton; only the second is measured as "pack".
    writeFileSync(resourcesPath, JSON.stringify(writeResources(dir, spec)))
    return
  }
  if (step === 'pack') {
    await writeParts(skeletonPath, skeletonParts(spec))
    console.log(`skeleton ${statSync(skeletonPath).size} bytes`)
    return
  }
  if (step === 'selftest') {
    // The streaming generator and the writer must give the same bytes.
    const { writePage } = await import('./writer.mjs')
    const nodes = Array.from({ length: 10 }, (_, i) => ({ tag: 'div', attrs: { id: `n${i}`, class: `row r${i % 20}` }, kids: [{ tag: 'p', kids: [`Row ${i}: the quick brown fox & the lazy dog’s.`] }, { tag: 'span', attrs: { class: 'tag' }, kids: [`label ${i}`] }, { tag: 'a', attrs: { href: `https://example.org/item/${i}` }, kids: ['more'] }] }))
    const written = writePage({ title: 'Synthetic page', css: [{ selectors: ['body'], decls: [['font-family', 'sans-serif']] }, { selectors: ['.row'], decls: [['margin', '2px']] }], body: nodes }, {}, { nonce: NONCE })
    const generated = [...skeletonParts({ nodes: 70 })].join('')
    console.log('writer equals generator:', written.bytes.toString() === generated, existsSync(root))
    return
  }
  const resources = JSON.parse(readFileSync(resourcesPath, 'utf8'))
  const manifest = manifestOf(spec.assets ?? 0)
  const finalPath = join(dir, 'final.html')
  const check = () => {
    const skeleton = readFileSync(skeletonPath)
    const result = checkSkeleton(skeleton, manifest)
    if (!result.ok) throw new Error(`skeleton rejected: ${result.reason}`)
    return skeleton
  }
  if (step === 'check') {
    check()
    console.log('accepted')
  } else if (step === 'insert') {
    await writeFinal(readFileSync(skeletonPath), manifest, resources, finalPath)
    console.log(`final ${statSync(finalPath).size} bytes`)
  } else if (step === 'verify') {
    console.log((await verifyInsertion(readFileSync(skeletonPath), manifest, resources, finalPath)) ? 'verified' : 'DIFFERENT')
  } else if (step === 'all') {
    const skeleton = check()
    await writeFinal(skeleton, manifest, resources, finalPath)
    console.log((await verifyInsertion(skeleton, manifest, resources, finalPath)) ? `verified ${statSync(finalPath).size} bytes` : 'DIFFERENT')
  }
}
if (import.meta.url === `file://${process.argv[1]}`) await main()
