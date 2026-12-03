import assert from 'node:assert/strict'
import { test } from 'node:test'
import { problems } from '../check-publishable.mjs'

const manifest = {
  name: '@packmein/core',
  license: 'MIT',
  publishConfig: { access: 'public' },
  repository: {
    type: 'git',
    url: 'git+https://github.com/permpress/packmein.git',
    directory: 'packages/core',
  },
  exports: { '.': { types: './dist/index.d.ts', default: './dist/index.js' } },
}
const packed = [
  'LICENSE',
  'README.md',
  'package.json',
  'src/index.ts',
  'dist/index.js',
  'dist/index.js.map',
  'dist/index.d.ts',
]
const core = { directory: 'core', manifest, sources: ['index.ts'], packed }
const harness = { directory: 'harness', manifest: { name: '@packmein/harness', private: true } }
const root = { name: 'workspace', private: true }

const check = (changes = {}) => problems({ root, packages: [{ ...core, ...changes }, harness] })

test('a prepared package beside private ones passes', () => {
  assert.deepEqual(check(), [])
})

test('a missing license, README or built file fails and is named', () => {
  for (const file of ['LICENSE', 'README.md', 'dist/index.d.ts', 'src/index.ts']) {
    const found = check({ packed: packed.filter((path) => path !== file) })
    assert.ok(found.includes(`@packmein/core: not packed: ${file}`), file)
  }
})

test('a packed test or configuration file fails and is named', () => {
  for (const file of ['test/errors.test.ts', 'tsconfig.json', 'src/settings.json']) {
    const found = check({ packed: [...packed, file] })
    assert.deepEqual(found, [`@packmein/core: should not be packed: ${file}`])
  }
})

test('a test file among the sources may not be packed', () => {
  const found = check({
    sources: ['index.ts', 'index.test.ts'],
    packed: [...packed, 'src/index.test.ts'],
  })
  assert.deepEqual(found, ['@packmein/core: should not be packed: src/index.test.ts'])
})

test('an exports target that is not packed fails', () => {
  const exports = { ...manifest.exports, './extra': './dist/extra.js' }
  assert.deepEqual(check({ manifest: { ...manifest, exports } }), [
    '@packmein/core: exports ./dist/extra.js, which is not packed',
  ])
})

test('a publishable package must be public, MIT and point at its own folder', () => {
  const faults = [
    { private: true },
    { publishConfig: undefined },
    { license: 'ISC' },
    { repository: { ...manifest.repository, url: 'git+https://github.com/other/fork.git' } },
    { repository: { ...manifest.repository, directory: 'packages/browser' } },
  ]
  for (const fault of faults)
    assert.equal(check({ manifest: { ...manifest, ...fault } }).length, 1, JSON.stringify(fault))
})

test('the root and every package outside the publish list must stay private', () => {
  const open = { directory: 'harness', manifest: { name: '@packmein/harness' } }
  assert.deepEqual(problems({ root: { name: 'workspace' }, packages: [core, open] }), [
    'workspace: must have "private": true',
    '@packmein/harness: must have "private": true',
  ])
})

test('a publishable package that was not found is a failure', () => {
  assert.deepEqual(problems({ root, packages: [harness] }), [
    'packages/core: listed as publishable but not found',
  ])
})
