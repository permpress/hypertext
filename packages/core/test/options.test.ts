import assert from 'node:assert/strict'
import { test } from 'node:test'
import { OPTION_DEFAULTS } from '../src/index.ts'

test('the defaults are the values of plan section 5.3 and nothing more', () => {
  assert.deepEqual(OPTION_DEFAULTS, {
    javascript: true,
    cookies: 'isolated',
    viewport: { width: 1280, height: 800 },
    formText: false,
    media: 'poster',
    fonts: 'embed',
    allowPrivateNetwork: false,
  })
})
