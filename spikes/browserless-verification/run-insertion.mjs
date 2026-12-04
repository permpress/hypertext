// Part 5: the step that inserts encoded bytes. The checker never sees them, so the second check must
// show that only the placeholders' places changed, and that markup disguised as an image stays inert.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { RUNNERS } from './src/browsers.mjs'
import { makeResources } from './src/cases.mjs'
import { checkSkeleton } from './src/checker.mjs'
import { mutate, rng } from './src/gen.mjs'
import { slotRanges, verifyInsertion, writeFinal } from './src/insertion.mjs'
import { materialize } from './src/materialize.mjs'
import { writePage } from './src/writer.mjs'

const out = new URL('./out/insertion/', import.meta.url).pathname
mkdirSync(out, { recursive: true })
const resources = makeResources(join(out, 'res'))
const t = (tag, attrs, ...kids) => ({ tag, attrs, kids })
const page = { css: [{ fontFace: { family: 'F', resource: 'font' } }, { selectors: ['p'], decls: [['background-image', { resource: 'img-gif' }]] }], body: [t('img', { src: { resource: 'img-png' }, alt: 'a' }), t('img', { src: { resource: 'img-jpeg' }, alt: 'b' }), t('img', { src: { resource: 'img-webp' }, alt: 'c' })] }
const written = writePage(page, resources)
const checked = checkSkeleton(written.bytes, written.manifest, { wantTree: true })
const finalPath = join(out, 'final.html')
await writeFinal(written.bytes, written.manifest, resources, finalPath)
const report = { checked: checked.ok, slots: written.manifest.slots.length, verifiedOriginal: await verifyInsertion(written.bytes, written.manifest, resources, finalPath) }

// Mutations of the final file: each must fail the second check.
const original = readFileSync(finalPath)
const r = rng(99)
let tried = 0, caught = 0, same = 0
const ranges = slotRanges(written.bytes, written.manifest)
for (let n = 0; n < 3000; n++) {
  let bytes = original
  // Half the time, aim at a base64 run; the rest anywhere.
  const aim = r.chance(0.5) ? original.indexOf(Buffer.from('iVBOR')) + r.int(40) : 0
  bytes = mutate(bytes, r, aim)
  if (bytes.equals(original)) { same++; continue }
  const path = join(out, 'mutant.html')
  writeFileSync(path, bytes)
  tried++
  if (!(await verifyInsertion(written.bytes, written.manifest, resources, path))) caught++
}
report.finalMutations = { tried, caught, unchanged: same }

// A resource that is not what its slot says.
const probes = {}
for (const [name, tamper] of Object.entries({
  'text file labelled png': () => { writeFileSync(join(out, 'res', 'liar'), 'not a png at all, just text'); return { liar: { path: join(out, 'res', 'liar'), mime: 'image/png', length: 27 } } },
  'size differs from the manifest': () => ({ liar: { ...resources['img-png'], length: resources['img-png'].length + 1 } }),
})) {
  const res = tamper()
  const manifest = { nonce: written.manifest.nonce, slots: [{ mime: 'image/png', resource: 'liar' }] }
  try {
    await writeFinal(Buffer.from('x'), manifest, res, join(out, 'x.html'))
    probes[name] = 'accepted'
  } catch (error) {
    probes[name] = `refused: ${error.message.slice(0, 70)}`
  }
}
report.resourceProbes = probes

// Markup labelled as an image: loaded with the policy removed, magic check on (svg starts like a png) and off.
const bait = {
  svgWithScript: resources['svg-as-png'],
  htmlAsPng: (() => { const path = join(out, 'res', 'html'); writeFileSync(path, '<html><body><img src="http://e7-sink.test/h" onerror="console.log(1)"><script>fetch("http://e7-sink.test/h2")</script>'); return { path, mime: 'image/png', length: 120 } })(),
}
const files = []
const labels = []
for (const [label, resource] of Object.entries(bait)) {
  for (const [place, p] of Object.entries({
    img: { body: [t('img', { src: { resource: 'bait' }, alt: 'x' })] },
    background: { css: [{ selectors: ['p'], decls: [['background-image', { resource: 'bait' }]] }], body: [t('p', {}, 'x')] },
  })) {
    const res = { bait: { ...resource, length: readFileSync(resource.path).length } }
    const w = writePage(p, res)
    const c = checkSkeleton(w.bytes, w.manifest, { wantTree: true })
    const path = join(out, `bait-${label}-${place}.html`)
    let magicHeld
    try { await materialize(w.bytes, w.manifest, res, c.tree, path); magicHeld = true } catch { magicHeld = false }
    if (!magicHeld) {
      // Without the first-bytes check, to see what it adds.
      await writeFinal(w.bytes, w.manifest, res, path, { checkMagic: false })
      writeFileSync(path, readFileSync(path, 'latin1').replace(/<meta http-equiv[^>]*>/, ''), 'latin1')
    }
    files.push(path)
    labels.push({ label, place, magicCheckPassed: magicHeld })
  }
}
report.bait = labels
report.baitLoads = {}
for (const [engine, run] of Object.entries(RUNNERS)) {
  const rows = []
  await run(files, (res, file) => rows.push({ file: file.split('/').pop(), requests: res.requests.length, scripts: res.scripts.length, console: res.console.length, dialogs: res.dialogs.length, connections: res.connections }))
  report.baitLoads[engine] = rows
}
console.log(JSON.stringify(report, null, 1))
writeFileSync(join(out, 'results.json'), JSON.stringify(report, null, 1))
