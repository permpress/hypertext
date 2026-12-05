import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  type CaptureItem,
  type NodeOp,
  PackmeinError,
  pack,
  RECORD_LIMITS,
  type Sink,
  type Spool,
  type Verifier,
} from '../src/index.ts'
import { build, h } from './helpers.ts'
import {
  collectingSink,
  countingSpool,
  pageItems,
  pageOf,
  resourceItems,
  sampleBytes,
  setupFor,
  TOP,
} from './pack-helpers.ts'

function codeOf(error: unknown): string | undefined {
  return error instanceof PackmeinError ? error.code : undefined
}

async function rejectionOf(
  items: Iterable<unknown> | AsyncIterable<unknown>,
  overrides: Parameters<typeof setupFor>[1] = {},
): Promise<{ code: string | undefined; message: string }> {
  const error = await pack(
    items as Iterable<CaptureItem>,
    setupFor(collectingSink().sink, overrides),
  ).then(
    () => undefined,
    (caught: unknown) => caught,
  )
  assert.ok(error, 'expected a rejection')
  return { code: codeOf(error), message: String((error as Error).message) }
}

/** A list that claims 10^12 entries, each a valid item, so that a loop that trusts the length never ends. */
function endlessList(entry: unknown): unknown[] {
  return new Proxy([], {
    get: (_target, key) => (key === 'length' ? 1e12 : typeof key === 'string' ? entry : undefined),
  })
}

test('a Proxy list of attributes or stylesheet segments that claims 10^12 entries is refused at once', async () => {
  const page = pageItems(pageOf('x'))
  const element = { op: 'element', id: 9, parent: 3, namespace: 'html', name: 'b' }
  const huge: unknown[] = [
    {
      kind: 'nodes',
      frame: 0,
      ops: [{ ...element, attributes: endlessList({ name: 'a', value: '' }) }],
    },
    { kind: 'stylesheet', frame: 0, scope: 0, segments: endlessList({ resource: 'r' }) },
  ]
  for (const item of huge) {
    const started = Date.now()
    const result = await rejectionOf([...page, item])
    assert.equal(result.code, 'INVALID_INPUT')
    assert.ok(Date.now() - started < 2_000)
  }
})

test('page text that is never written still counts: 130 text nodes of 1 MiB are refused before they pile up', async () => {
  const text = 'x'.repeat(RECORD_LIMITS.textLength)
  const shell = build(pageOf())
  async function* items(): AsyncIterable<CaptureItem> {
    yield TOP
    yield { kind: 'nodes', frame: 0, ops: shell }
    for (let index = 0; index < 130; index += 1) {
      const op: NodeOp = { op: 'text', id: 10 + index, parent: 3, text }
      yield { kind: 'nodes', frame: 0, ops: [op] }
    }
  }
  const result = await rejectionOf(items())
  assert.equal(result.code, 'INVALID_INPUT')
  assert.match(result.message, /code units of text/)
})

test('a canvas image or form value over the attribute limit is refused', async () => {
  const page = pageItems(pageOf('x'))
  const long = 'x'.repeat(RECORD_LIMITS.attributeLength + 1)
  for (const state of [
    { type: 'canvas', image: long },
    { type: 'value', value: long },
  ]) {
    const result = await rejectionOf([...page, { kind: 'state', frame: 0, node: 1, state }])
    assert.equal(result.code, 'INVALID_INPUT')
  }
})

/** A top frame whose body holds `textNodes` text nodes, in records of the usual size. */
function crowdedPage(textNodes: number): CaptureItem[] {
  const filler: NodeOp[] = Array.from({ length: textNodes }, (_, index) => ({
    op: 'text',
    id: 10 + index,
    parent: 3,
    text: 'x',
  }))
  const records: CaptureItem[] = [TOP, { kind: 'nodes', frame: 0, ops: build(pageOf()) }]
  for (let start = 0; start < filler.length; start += RECORD_LIMITS.opsPerBatch) {
    records.push({
      kind: 'nodes',
      frame: 0,
      ops: filler.slice(start, start + RECORD_LIMITS.opsPerBatch),
    })
  }
  return records
}

test('unwritten records count against the same budget as nodes, before any bytes are spooled', async () => {
  const records = crowdedPage(RECORD_LIMITS.nodes - 5)
  for (let index = 0; index < 6; index += 1) {
    records.push({ kind: 'stylesheet', frame: 0, scope: 0, segments: [] })
  }
  const { spool, counts } = countingSpool()
  const result = await rejectionOf(records, { spool })
  assert.equal(result.code, 'INVALID_INPUT')
  assert.match(result.message, /operations and unwritten records/)
  assert.equal(counts.writes, 0)
})

test('limits.nodes cannot raise the limit and limits.frameDepth cannot pass the maximum', async () => {
  const raised = await rejectionOf(crowdedPage(RECORD_LIMITS.nodes), {
    options: { limits: { nodes: 10_000_000 } },
  })
  assert.equal(raised.code, 'INVALID_INPUT')
  const deep = await rejectionOf(pageItems(pageOf('x')), {
    options: { limits: { frameDepth: 999 } },
  })
  assert.match(deep.message, /frameDepth/)
})

function abortableSignal() {
  const listeners: (() => void)[] = []
  const signal = {
    aborted: false,
    addEventListener(_type: 'abort', listener: () => void) {
      listeners.push(listener)
    },
    removeEventListener(_type: 'abort', listener: () => void) {
      listeners.splice(listeners.indexOf(listener), 1)
    },
  }
  return {
    signal,
    listeners,
    abort() {
      signal.aborted = true
      for (const listener of [...listeners]) listener()
    },
  }
}

test('an abort ends a stream that never yields, a verifier that never answers, and a spool that yields only empty chunks', async () => {
  const never = new Promise<never>(() => {})

  const first = abortableSignal()
  const stuckStream: AsyncIterable<CaptureItem> = {
    [Symbol.asyncIterator]: () => ({ next: () => never }),
  }
  const pending = pack(
    stuckStream,
    setupFor(collectingSink().sink, { options: { signal: first.signal } }),
  )
  first.abort()
  await assert.rejects(pending, (error) => codeOf(error) === 'ABORTED')
  assert.equal(first.listeners.length, 0)

  const second = abortableSignal()
  const stuckVerifier: Verifier = () => never
  const verifying = pack(
    pageItems(pageOf('x')),
    setupFor(collectingSink().sink, { verify: stuckVerifier, options: { signal: second.signal } }),
  )
  setTimeout(() => second.abort(), 5)
  await assert.rejects(verifying, (error) => codeOf(error) === 'ABORTED')

  const third = abortableSignal()
  const { spool } = countingSpool()
  let reads = 0
  const emptyForever: Spool = {
    ...spool,
    async *read() {
      for (;;) {
        reads += 1
        if (reads === 50) third.abort()
        yield new Uint8Array(0)
      }
    },
  }
  const items = [
    ...pageItems(pageOf(h('img', { src: { resource: 'a' } }))),
    ...resourceItems('a', sampleBytes(3)),
  ]
  await assert.rejects(
    pack(
      items,
      setupFor(collectingSink().sink, { spool: emptyForever, options: { signal: third.signal } }),
    ),
    (error) => codeOf(error) === 'ABORTED',
  )
  assert.ok(reads < 100)
})

test('a verifier that throws a value with no string form still fails with UNSAFE_OUTPUT', async () => {
  const verify: Verifier = async () => {
    throw Object.create(null)
  }
  const result = await rejectionOf(pageItems(pageOf('x')), { verify })
  assert.equal(result.code, 'UNSAFE_OUTPUT')
})

test('a sink is never called when the stream is cut short', async () => {
  let called = false
  const sink: Sink = {
    async write() {
      called = true
    },
  }
  await assert.rejects(pack([TOP, { kind: 'nodes', frame: 0, ops: [] }], setupFor(sink)))
  assert.equal(called, false)
})
