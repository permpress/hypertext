import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { allows, declared, installedPackages, problems } from '../check-licenses.mjs'

const today = '2026-12-03'
const entry = (license) => ({ name: 'planted', version: '1.0.0', license })
const check = (license, exceptions = []) =>
  problems({ installed: [entry(license)], exceptions, today })
const exception = {
  package: 'planted',
  version: '1.0.0',
  license: 'MPL-2.0',
  ownerYes: 'yes, allow it',
  reason: 'needed',
  reviewBy: '2027-01-01',
}

test('a forbidden license fails and names the package', () => {
  assert.deepEqual(check('GPL-3.0'), ['planted@1.0.0: license GPL-3.0 is not allowed'])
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
  assert.ok(allows('(MIT OR Apache-2.0 WITH LLVM-exception)'))
  assert.ok(allows('Apache-2.0 WITH LLVM-exception OR MIT'))
  assert.ok(!allows('MIT WITH'))
})

test('a complete, current exception passes for its own package and license only', () => {
  assert.deepEqual(check('MPL-2.0', [exception]), [])
  assert.equal(check('GPL-3.0', [exception]).length, 2)
  assert.equal(check('MPL-2.0', [{ ...exception, version: '2.0.0' }]).length, 2)
})

test('an exception that no longer matches anything fails', () => {
  assert.equal(check('MIT', [exception]).length, 1)
})

test("an exception without the owner's yes, a reason or a date, or past it, fails", () => {
  const broken = [
    { ownerYes: '' },
    { reason: undefined },
    { reviewBy: ' ' },
    { reviewBy: 'soon' },
    { reviewBy: '2027-02-30' },
    { reviewBy: '2026-12-02' },
    { reviewBy: '9999-01-01' },
    { version: undefined },
  ]
  for (const change of broken)
    assert.equal(check('MPL-2.0', [{ ...exception, ...change }]).length, 2, JSON.stringify(change))
})

test('an empty listing is a failure, not a pass', () => {
  assert.equal(problems({ installed: [], exceptions: [], today }).length, 1)
})

test('only a declared license counts, whatever a LICENSE file says', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'licenses-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  writeFileSync(join(root, 'package.json'), '{ "version": "1.0.0" }')
  writeFileSync(join(root, 'LICENSE'), 'Not released under the MIT license')
  assert.deepEqual(declared(root), { version: '1.0.0', license: '(none)' })
})

test('the real listing reaches the dependencies of workspace packages', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'licenses-workspace-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const write = (path, value) => writeFileSync(join(root, path), JSON.stringify(value))
  for (const folder of ['planted', 'packages/member'])
    mkdirSync(join(root, folder), { recursive: true })
  writeFileSync(join(root, 'pnpm-workspace.yaml'), 'packages:\n  - packages/*\n')
  write('package.json', { name: 'root', private: true })
  write('planted/package.json', { name: 'planted', version: '1.0.0', license: 'GPL-3.0' })
  execFileSync('tar', ['-czf', 'planted.tgz', 'planted'], { cwd: root })
  write('packages/member/package.json', {
    name: 'member',
    version: '1.0.0',
    dependencies: { planted: 'file:../../planted.tgz' },
  })
  execFileSync('pnpm', ['install', '--offline', '--ignore-scripts'], { cwd: root, stdio: 'ignore' })
  assert.deepEqual(installedPackages(root), [entry('GPL-3.0')])
})
