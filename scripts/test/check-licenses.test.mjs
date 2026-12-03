import assert from 'node:assert/strict'
import { test } from 'node:test'
import { allows, problems } from '../check-licenses.mjs'

const today = '2026-12-03'
const listing = (license) => ({ [license]: [{ name: 'planted', license }] })
const check = (license, exceptions = []) =>
  problems({ listing: listing(license), exceptions, today })
const exception = {
  package: 'planted',
  license: 'MPL-2.0',
  ownerYes: 'yes, allow it',
  reason: 'needed',
  reviewBy: '2027-01-01',
}

test('a forbidden license fails and names the package', () => {
  assert.deepEqual(check('GPL-3.0'), ['planted: license GPL-3.0 is not allowed'])
})

test('a missing or unreadable license fails', () => {
  for (const license of ['', 'Unknown', 'SEE LICENSE IN FILE', '(MIT', 'MIT OR', 'MIT)'])
    assert.equal(check(license).length, 1, license)
})

test('one allowed side of OR is enough, and AND needs both', () => {
  assert.ok(allows('(MIT OR GPL-3.0)'))
  assert.ok(allows('MIT AND ISC'))
  assert.ok(allows('GPL-3.0 AND GPL-2.0 OR MIT'))
  assert.ok(!allows('MIT AND GPL-3.0'))
  assert.ok(!allows('(MIT OR ISC) AND GPL-3.0'))
  assert.ok(!allows('Apache-2.0 WITH LLVM-exception'))
})

test('a complete, current exception passes for its own package and license only', () => {
  assert.deepEqual(check('MPL-2.0', [exception]), [])
  assert.equal(check('GPL-3.0', [exception]).length, 1)
})

test("an exception without the owner's yes, a reason or a date, or past it, fails", () => {
  const broken = [
    { ownerYes: '' },
    { reason: undefined },
    { reviewBy: ' ' },
    { reviewBy: 'soon' },
    { reviewBy: '2027-02-30' },
    { reviewBy: '2026-12-02' },
  ]
  for (const change of broken)
    assert.equal(check('MPL-2.0', [{ ...exception, ...change }]).length, 2, JSON.stringify(change))
})

test('an empty listing is a failure, not a pass', () => {
  assert.equal(problems({ listing: {}, exceptions: [], today }).length, 1)
})
