import assert from 'node:assert/strict'
import { test } from 'node:test'
import { type CaptureOptions, PackmeinError } from '@packmein/core'
import { type SnapshotHooks, snapshot, unsupportedInPage } from '../src/index.ts'

test('a page honors the options it can and names the ones it cannot', () => {
  const honored: CaptureOptions[] = [
    {},
    { media: 'embed' },
    { fonts: 'local' },
    { limits: { nodes: 10, frameDepth: 2 } },
    { signal: new AbortController().signal },
    { formText: false },
    { scroll: false },
    { javascript: true },
    { allowPrivateNetwork: false },
  ]
  for (const options of honored) assert.deepEqual(unsupportedInPage(options), [], String(options))

  const refused: [CaptureOptions, string[]][] = [
    [{ javascript: false }, ['javascript']],
    [{ cookies: 'off' }, ['cookies']],
    [{ cookies: { file: 'jar.txt' } }, ['cookies']],
    [{ cookies: { profile: 'p' } }, ['cookies']],
    [{ cookies: 'isolated' }, ['cookies']],
    [{ scroll: true }, ['scroll']],
    [{ viewport: { width: 1, height: 1 } }, ['viewport']],
    [{ timeouts: {} }, ['timeouts']],
    [{ allowPrivateNetwork: true }, ['allowPrivateNetwork']],
    [{ formText: true }, ['formText']],
    [
      { javascript: false, cookies: 'off', scroll: true, timeouts: { totalMs: 1 } },
      ['javascript', 'cookies', 'scroll', 'timeouts'],
    ],
  ]
  for (const [options, names] of refused) assert.deepEqual(unsupportedInPage(options), names)
})

test('an option that cannot be read, or is not an object, is invalid input', () => {
  const throwing = {
    get javascript(): boolean {
      throw new Error('boom')
    },
  }
  for (const options of [throwing, null, 'text', 7]) {
    assert.throws(
      () => unsupportedInPage(options as CaptureOptions),
      (error) => error instanceof PackmeinError && error.code === 'INVALID_INPUT',
    )
  }
})

/** A document that nothing may touch: a test that reads one fails loudly. */
const untouchable = new Proxy(
  {},
  {
    get() {
      throw new Error('the document was read')
    },
  },
) as Document

test('snapshot names each unsupported option and reads nothing', async () => {
  await assert.rejects(
    snapshot(untouchable, { javascript: false, cookies: 'off', scroll: true }),
    (error) =>
      error instanceof PackmeinError &&
      error.code === 'UNSUPPORTED_OPTION' &&
      /javascript, cookies, scroll/.test(error.message),
  )
  await assert.rejects(
    snapshot(untouchable, { formText: true }),
    (error) => error instanceof PackmeinError && /formText/.test(error.message),
  )
})

test('snapshot with an aborted signal rejects with ABORTED and reads nothing', async () => {
  const aborted = AbortSignal.abort()
  await assert.rejects(
    snapshot(untouchable, { signal: aborted }),
    (error) => error instanceof PackmeinError && error.code === 'ABORTED',
  )
})

test('snapshot rejects with a promise, never with a throw', () => {
  const pending = snapshot(untouchable, { cookies: 'off' })
  assert.ok(pending instanceof Promise)
  return assert.rejects(pending)
})

test('importing the package in Node saves nothing and reads no DOM', async () => {
  const imported = await import('../src/index.ts')
  assert.equal(typeof imported.walk, 'function')
  assert.equal(typeof imported.install, 'function')
  assert.equal(typeof imported.INSTALL_SCRIPT, 'string')
  assert.equal('Node' in globalThis, false)
})

test('the hook types accept what plan section 5.1 names', () => {
  const hooks = {
    fetchResource: async function* () {},
    captureFrame: async function* () {},
    closedShadowRoot: () => null,
    elementImage: async () => undefined,
  } satisfies SnapshotHooks
  // @ts-expect-error a closed shadow root is found synchronously: a promise is not a root
  const asynchronous: SnapshotHooks = { closedShadowRoot: async () => null }
  void [hooks, asynchronous]
})
