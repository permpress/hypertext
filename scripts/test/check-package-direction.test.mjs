import assert from 'node:assert/strict'
import { test } from 'node:test'
import { problems } from '../check-package-direction.mjs'

const pack = (directory, fields = {}) => ({
  directory,
  manifest: { name: `@packmein/${directory}`, ...fields },
})
const link = { '@packmein/browser': 'workspace:*' }

test('the planned direction passes, and the private harness may use anything', () => {
  const packages = [
    pack('core', { dependencies: { 'css-tree': '1.0.0' }, devDependencies: { tool: '1.0.0' } }),
    pack('browser', { dependencies: { '@packmein/core': 'workspace:*' } }),
    pack('harness', { private: true, devDependencies: link }),
  ]
  assert.deepEqual(problems(packages), [])
})

test('core may not depend on browser, in any dependency field', () => {
  for (const field of ['dependencies', 'devDependencies', 'peerDependencies']) {
    const found = problems([pack('core', { [field]: link }), pack('browser')])
    assert.deepEqual(found, ['@packmein/core: may not depend on @packmein/browser'], field)
  }
})

test('an unplanned runtime dependency fails', () => {
  assert.equal(problems([pack('core', { dependencies: { parse5: '1.0.0' } })]).length, 1)
})

test('nothing may depend on the harness, which must stay private', () => {
  const user = pack('browser', { devDependencies: { '@packmein/harness': 'workspace:*' } })
  assert.equal(problems([user, pack('harness', { private: true })]).length, 1)
  assert.equal(problems([pack('harness')]).length, 1)
})

test('a package outside the plan, or misnamed, fails', () => {
  assert.equal(problems([pack('extra')]).length, 1)
  assert.equal(problems([{ directory: 'core', manifest: { name: 'core' } }]).length, 1)
})

test('an alias, a link or a range cannot stand in for an allowed dependency', () => {
  const disguises = [
    { devDependencies: { b: 'workspace:@packmein/browser@*' } },
    { devDependencies: { b: 'link:../browser' } },
    { dependencies: { 'css-tree': 'npm:express@5.0.0' } },
    { dependencies: { 'css-tree': '^3.0.0' } },
    { devDependencies: { '@packmein/missing': 'workspace:*' } },
  ]
  for (const fields of disguises)
    assert.ok(problems([pack('core', fields), pack('browser')]).length, JSON.stringify(fields))
})

test('finding no packages is a failure', () => {
  assert.equal(problems([]).length, 1)
})
