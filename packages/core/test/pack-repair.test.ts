import assert from 'node:assert/strict'
import { test } from 'node:test'
import { type CaptureItem, PackmeinError, pack, type Report, type Verifier } from '../src/index.ts'
import { build, h, iframeOf } from './helpers.ts'
import {
  collectingSink,
  countingSpool,
  nodesItems,
  pageItems,
  pageOf,
  resourceItems,
  sampleBytes,
  setupFor,
  TOP,
} from './pack-helpers.ts'
import { ruleVerifier } from './repair-helpers.ts'

const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes)

const REPAIRED = { code: 'nesting-repaired', detail: 'top document: split p (1)' }

test('a p closed by a block is repaired, written once verified, and reported as one loss that leaves the status complete', async () => {
  const verify = ruleVerifier()
  const out = collectingSink()
  const report = await pack(
    pageItems(pageOf(h('p', {}, 'before', h('div', {}, 'in'), 'after'))),
    setupFor(out.sink, { verify }),
  )
  assert.match(text(out.bytes()), /<body><p>before<\/p><div>in<\/div><p>after<\/p><\/body>/)
  assert.equal(text(out.bytes()), verify.calls.at(-1))
  assert.equal(verify.calls.length, 2)
  assert.equal(report.status, 'complete')
  assert.deepEqual(report.losses, [REPAIRED])
})

test("the repair loss comes after the losses found before packing and the serializer's", async () => {
  const out = collectingSink()
  const report = await pack(
    pageItems(pageOf(h('script', {}), h('p', {}, h('div')))),
    setupFor(out.sink, {
      verify: ruleVerifier(),
      losses: [{ code: 'frame-unreadable', detail: 'earlier' }],
    }),
  )
  assert.deepEqual(
    report.losses.map(({ code }) => code),
    ['frame-unreadable', 'element-dropped-by-policy', 'nesting-repaired'],
  )
})

test('a page with no nesting defect is written as before, with no repair loss', async () => {
  const verify = ruleVerifier()
  const out = collectingSink()
  const report = await pack(pageItems(pageOf(h('p', {}, 'x'))), setupFor(out.sink, { verify }))
  assert.equal(verify.calls.length, 1)
  assert.deepEqual(report.losses, [])
  assert.equal(report.status, 'complete')
})

test("a difference outside the three classes is refused with the verifier's reason and path, and nothing is written", async () => {
  const out = collectingSink()
  const { spool, counts } = countingSpool()
  const verify: Verifier = async () => ({
    ok: false,
    reason: 'mismatch',
    path: 'html[0]/body[1]/div[0]/span[0]',
    detail: 'the parser read no node here',
  })
  await assert.rejects(
    pack(pageItems(pageOf(h('div', {}, h('span')))), setupFor(out.sink, { verify, spool })),
    (error) =>
      error instanceof PackmeinError &&
      error.code === 'UNSAFE_OUTPUT' &&
      error.message ===
        'output refused: mismatch at html[0]/body[1]/div[0]/span[0]: the parser read no node here',
  )
  assert.equal(out.writes.length, 0)
  assert.equal(counts.releases, 1)
})

test('a tree that needs more repairs than the cap is refused and the sink is never written', async () => {
  const defects = Array.from({ length: 61 }, () => h('p', {}, h('div')))
  const out = collectingSink()
  await assert.rejects(
    pack(pageItems(pageOf(...defects)), setupFor(out.sink, { verify: ruleVerifier() })),
    /output refused: mismatch at html\[0]\/body\[1]\/p\[\d+]\/div\[0]/,
  )
  assert.equal(out.writes.length, 0)
})

test('the sink gets the skeleton the verifier accepted last, with the tokens replaced by base64', async () => {
  const bytes = sampleBytes(1_000)
  const verify = ruleVerifier()
  const out = collectingSink()
  const items = [
    ...pageItems(pageOf(h('p', {}, h('div'), h('img', { src: { resource: 'a' } })))),
    ...resourceItems('a', bytes),
  ]
  const report = await pack(items, setupFor(out.sink, { verify }))
  const final = verify.calls.at(-1) ?? ''
  assert.equal(final.match(/pm[0-9a-f]{32}[0-9a-z]{8}/g)?.length, 1)
  assert.match(
    text(out.bytes()),
    /<div><\/div><p><img src="data:image\/png;base64,[A-Za-z0-9+/=]+"><\/p>/,
  )
  assert.deepEqual(
    report.resources.map(({ outcome }) => outcome),
    ['embedded'],
  )
})

function frameItems(
  top: ReturnType<typeof pageOf>,
  child: ReturnType<typeof pageOf>,
): CaptureItem[] {
  return [TOP, { ...TOP, frame: 1 }, ...nodesItems(build(top), 0), ...nodesItems(build(child), 1)]
}

test('a defect inside a frame is repaired there, the srcdoc is written again, and one loss names the frame', async () => {
  const top = pageOf(iframeOf(1), h('p', {}, h('div')))
  const child = pageOf(h('p', {}, 'a', h('div'), 'b'))
  const verify = ruleVerifier()
  const out = collectingSink()
  const report = await pack(frameItems(top, child), setupFor(out.sink, { verify }))
  const written = text(out.bytes())
  assert.match(
    written,
    /srcdoc="[^"]*&lt;p&gt;a&lt;\/p&gt;&lt;div&gt;&lt;\/div&gt;&lt;p&gt;b&lt;\/p&gt;/,
  )
  assert.deepEqual(report.losses, [
    { code: 'nesting-repaired', detail: 'frame html[0]/body[1]/iframe[0]: split p (1)' },
    { code: 'nesting-repaired', detail: 'top document: split p (1)' },
  ] satisfies Report['losses'])
})

test('an abort during a repair step ends the run with ABORTED and writes nothing', async () => {
  const state = { aborted: false }
  const signal = {
    get aborted() {
      return state.aborted
    },
    addEventListener() {},
    removeEventListener() {},
  }
  const inner = ruleVerifier()
  const verify: Verifier = async (bytes, tree) => {
    const result = await inner(bytes, tree)
    state.aborted = inner.calls.length === 2
    return result
  }
  const out = collectingSink()
  const { spool, counts } = countingSpool()
  await assert.rejects(
    pack(
      pageItems(pageOf(h('p', {}, h('div')), h('p', {}, h('div')), h('p', {}, h('div')))),
      setupFor(out.sink, { verify, spool, options: { signal } }),
    ),
    (error) => error instanceof PackmeinError && error.code === 'ABORTED',
  )
  assert.equal(out.writes.length, 0)
  assert.equal(counts.releases, 1)
  assert.equal(inner.calls.length, 2)
})
