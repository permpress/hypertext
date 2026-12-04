import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { dryRunPack, problems } from '../check-publishable.mjs'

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
const rootManifest = { name: 'workspace', private: true }

const changesetConfig = { access: 'public', fixed: [['@packmein/core']] }

const check = (changes = {}) =>
  problems({ rootManifest, changesetConfig, packages: [{ ...core, ...changes }, harness] })

test('a prepared package beside private ones passes', () => {
  assert.deepEqual(check(), [])
})

test('a missing license, README or built file fails and is named', () => {
  for (const file of ['LICENSE', 'README.md', 'dist/index.d.ts', 'src/index.ts']) {
    const found = check({ packed: packed.filter((path) => path !== file) })
    assert.ok(found.includes(`@packmein/core: not packed: ${file}`), file)
  }
})

test('a stray packed file fails and is named', () => {
  for (const file of ['test/errors.test.ts', 'tsconfig.json', 'src/settings.json']) {
    const found = check({ packed: [...packed, file] })
    assert.deepEqual(found, [`@packmein/core: should not be packed: ${file}`])
  }
})

test('a test file, helper or fixture among the sources may not be packed', () => {
  const strays = [
    'index.test.ts',
    'index.spec.ts',
    'index.bench.ts',
    'test-helpers.ts',
    '__mocks__/page.ts',
    'fixtures/page.ts',
    'test/page.ts',
    'test.ts',
    'testing.ts',
    'fixtures.ts',
    'page_test.ts',
    'page_spec.ts',
    'page-bench.ts',
    'page.fixture.ts',
    'page.mock.ts',
    'test_helpers.ts',
    'test.helpers.ts',
    'Test-helpers.ts',
    'page.Test.ts',
    'spec/page.ts',
    'testing/page.ts',
    'bench/load.ts',
    'benchmarks/load.ts',
    'mocks/page.ts',
    'Fixtures/page.ts',
    'page_fixtures/page.ts',
  ]
  for (const stray of strays) {
    const found = check({ sources: ['index.ts', stray], packed: [...packed, `src/${stray}`] })
    assert.deepEqual(found, [`@packmein/core: should not be packed: src/${stray}`])
  }
})

test('a name that only contains one of those words still ships', () => {
  const names = ['latest', 'contest/page', 'inspect', 'testimony', 'pageTest', 'mockingbird']
  for (const name of names) {
    const files = [`src/${name}.ts`, `dist/${name}.js`, `dist/${name}.js.map`, `dist/${name}.d.ts`]
    const found = check({ sources: ['index.ts', `${name}.ts`], packed: [...packed, ...files] })
    assert.deepEqual(found, [], name)
  }
})

test('only a .ts source is expected to be built', () => {
  for (const other of ['globals.d.ts', 'legacy.mts', 'legacy.cts']) {
    const found = check({ sources: ['index.ts', other], packed: [...packed, `src/${other}`] })
    assert.deepEqual(found, [`@packmein/core: should not be packed: src/${other}`])
  }
})

test('an exports target that is not packed fails', () => {
  const exports = { ...manifest.exports, './extra': './dist/extra.js' }
  assert.deepEqual(check({ manifest: { ...manifest, exports } }), [
    '@packmein/core: exports ./dist/extra.js, which is not packed',
  ])
})

test('a publishable package must be public, MIT and point at its own folder', () => {
  const { repository } = manifest
  const faults = [
    [{ private: true }, 'is publishable, so it may not be private'],
    [{ publishConfig: undefined }, 'needs publishConfig.access "public"'],
    [{ license: 'ISC' }, 'needs license "MIT"'],
    [
      { repository: { ...repository, url: 'git+https://github.com/other/fork.git' } },
      `needs repository.url ${repository.url}`,
    ],
    [
      { repository: { ...repository, directory: 'packages/browser' } },
      'needs repository.directory packages/core',
    ],
  ]
  for (const [fault, message] of faults)
    assert.deepEqual(check({ manifest: { ...manifest, ...fault } }), [`@packmein/core: ${message}`])
})

test('the root and every package outside the publish list must stay private', () => {
  const open = { directory: 'harness', manifest: { name: '@packmein/harness' } }
  assert.deepEqual(
    problems({ rootManifest: { name: 'workspace' }, changesetConfig, packages: [core, open] }),
    ['workspace: must have "private": true', '@packmein/harness: must have "private": true'],
  )
})

test('a publishable package that was not found is a failure', () => {
  assert.deepEqual(problems({ rootManifest, changesetConfig, packages: [harness] }), [
    'packages/core: listed as publishable but not found',
  ])
})

test('Changesets must be public and share one version across the publishable packages', () => {
  const faults = [
    [{ access: 'restricted' }, 'needs "access": "public"'],
    [{ fixed: [] }, 'needs one "fixed" group naming @packmein/core'],
    [{ fixed: [['@packmein/other']] }, 'needs one "fixed" group naming @packmein/core'],
  ]
  for (const [fault, message] of faults) {
    const found = problems({
      rootManifest,
      changesetConfig: { ...changesetConfig, ...fault },
      packages: [core, harness],
    })
    assert.deepEqual(found, [`.changeset/config.json: ${message}`])
  }
})

test('what a prepack script prints does not break the file list', () => {
  const directory = mkdtempSync(join(tmpdir(), 'noisy-pack-'))
  const prepack = `node -e "console.log('built'); console.log('{ done }')"`
  // Without the workspace's pnpm version, Corepack under an empty home would download another.
  const workspace = readFileSync(new URL('../../package.json', import.meta.url), 'utf8')
  const { packageManager } = JSON.parse(workspace)
  const noisy = { name: 'noisy', version: '1.0.0', packageManager, scripts: { prepack } }
  try {
    writeFileSync(join(directory, 'package.json'), JSON.stringify(noisy))
    assert.deepEqual(dryRunPack(directory), ['package.json'])
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})
