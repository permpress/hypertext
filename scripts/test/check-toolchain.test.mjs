import assert from 'node:assert/strict'
import { test } from 'node:test'
import { pnpmPin, problems } from '../check-toolchain.mjs'

const pins = { node: '24', engines: '>=24', pnpm: '12.23.0', bun: '1.4.4' }
const good = { node: '24.19.0', pnpm: '12.23.0', bun: '1.4.4' }

test('pinned tools and a newer Node pass', () => {
  assert.deepEqual(problems({ pins, found: good }), [])
  assert.deepEqual(problems({ pins, found: { ...good, node: '26.0.0' } }), [])
})

test('a missing Bun is named with the version to install', () => {
  assert.deepEqual(problems({ pins, found: { ...good, bun: null } }), ['missing: bun 1.4.4'])
})

test('an old Node and a wrong pnpm are both reported', () => {
  assert.equal(problems({ pins, found: { ...good, node: '22.1.0', pnpm: '11.20.0' } }).length, 2)
})

test('engines that disagree with .nvmrc are reported', () => {
  assert.equal(problems({ pins: { ...pins, engines: '>=22' }, found: good }).length, 1)
})

test('an integrity hash is not part of the pnpm version', () => {
  assert.equal(pnpmPin('pnpm@12.23.0+sha512.abc'), '12.23.0')
})
