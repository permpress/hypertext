import { test } from 'node:test'
import {
  type AbortSignalLike,
  type CaptureOptions,
  type CaptureRecord,
  ERROR_CODES,
  type ResourceChunk,
} from '../src/index.ts'

// `tsc -p tsconfig.test.json` in `typecheck` is the check; nothing is asserted at run time.
test('the types accept what the plan allows and refuse what it does not', () => {
  const signal: AbortSignalLike = new AbortController().signal
  const accepted: CaptureOptions = { cookies: 'off', javascript: false, signal }

  // @ts-expect-error 'on' is not a cookie mode
  const badCookies: CaptureOptions = { cookies: 'on' }

  const chunk: ResourceChunk = {
    kind: 'chunk',
    handle: 'r1',
    index: 0,
    data: new Uint8Array(),
    last: true,
  }

  const byteRecord: CaptureRecord = {
    kind: 'resource',
    handle: 'r1',
    url: 'u',
    status: 'loaded',
    // @ts-expect-error only a chunk holds bytes
    data: new Uint8Array(),
  }

  // @ts-expect-error an optional field is left out, not set to undefined
  const undefinedField: CaptureRecord = {
    kind: 'stylesheet',
    frame: 0,
    scope: 0,
    segments: [],
    owner: undefined,
  }

  void [accepted, badCookies, chunk, byteRecord, undefinedField]
})

test('UNSUPPORTED_OPTION is among the error codes', () => {
  const codes: readonly string[] = ERROR_CODES
  if (!codes.includes('UNSUPPORTED_OPTION')) throw new Error('UNSUPPORTED_OPTION is missing')
})
