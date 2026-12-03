import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ERROR_CODES, PackmeinError } from '../src/index.ts'

test('the error codes are the eight the plan names', () => {
  assert.deepEqual(
    [...ERROR_CODES],
    [
      'INVALID_INPUT',
      'UNSUPPORTED_OPTION',
      'NO_BROWSER',
      'NAVIGATION',
      'BLOCKED_ADDRESS',
      'TIMEOUT_NO_SNAPSHOT',
      'UNSAFE_OUTPUT',
      'ABORTED',
    ],
  )
})

test('an error carries its code, message and name', () => {
  const error = new PackmeinError('NO_BROWSER', 'no Chrome found')
  assert.ok(error instanceof Error)
  assert.ok(error instanceof PackmeinError)
  assert.equal(error.code, 'NO_BROWSER')
  assert.equal(error.message, 'no Chrome found')
  assert.equal(error.name, 'PackmeinError')
  assert.equal(error.cause, undefined)
})

test('an error keeps its cause', () => {
  const cause = new Error('socket closed')
  assert.equal(new PackmeinError('NAVIGATION', 'load failed', { cause }).cause, cause)
})
