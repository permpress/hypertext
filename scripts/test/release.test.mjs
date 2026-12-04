import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  findToPublish,
  isOlder,
  isOnRegistry,
  latestOnRegistry,
  publishMissing,
  refuseOlderThanLatest,
} from '../release.mjs'

const core = { directory: 'core', manifest: { name: '@packmein/core', version: '0.1.0' } }
const harness = { directory: 'harness', manifest: { name: '@packmein/harness', private: true } }
const answering =
  (status, body = {}) =>
  async () => ({ status, json: async () => body })
const toPublish = (changes) =>
  findToPublish({
    packages: [core, harness],
    isPublished: async () => false,
    versionBefore: () => '0.0.9',
    ...changes,
  })

test('a version the registry lacks and this push set is to be published', async () => {
  assert.deepEqual(await toPublish(), [
    { name: '@packmein/core', version: '0.1.0', directory: 'core' },
  ])
})

test('a merge with no new version publishes nothing', async () => {
  assert.deepEqual(await toPublish({ isPublished: async () => true }), [])
})

test('a package outside the publish list is never looked up', async () => {
  const asked = []
  await toPublish({
    isPublished: async (name) => {
      asked.push(name)
      return false
    },
  })
  assert.deepEqual(asked, ['@packmein/core'])
})

test('an unpublished version that an earlier push set is skipped with a warning', async () => {
  const warnings = []
  const found = await toPublish({ versionBefore: () => '0.1.0', warn: (m) => warnings.push(m) })
  assert.deepEqual(found, [])
  assert.match(warnings[0], /@packmein\/core@0\.1\.0 .* earlier push/)
})

test('a push whose earlier commit is unknown publishes the unpublished version', async () => {
  assert.equal((await toPublish({ versionBefore: () => undefined })).length, 1)
})

test('the registry is asked, without a cache, about the exact scoped version', async () => {
  let asked
  await isOnRegistry('@packmein/core', '0.1.0', async (url, options) => {
    asked = { url, options }
    return { status: 200 }
  })
  assert.equal(asked.url, 'https://registry.npmjs.org/@packmein%2Fcore/0.1.0')
  assert.equal(asked.options.headers['cache-control'], 'no-cache')
})

test('200 means published and 404 means not published', async () => {
  assert.equal(await isOnRegistry('@packmein/core', '0.1.0', answering(200)), true)
  assert.equal(await isOnRegistry('@packmein/core', '0.1.0', answering(404)), false)
})

test('any other answer stops the release instead of guessing', async () => {
  for (const status of [429, 500, 503]) {
    await assert.rejects(isOnRegistry('@packmein/core', '0.1.0', answering(status)), /answered/)
    await assert.rejects(latestOnRegistry('@packmein/core', answering(status)), /answered/)
  }
})

test('the latest version comes from the dist-tags, and a new package has none', async () => {
  const body = { 'dist-tags': { latest: '0.0.2' } }
  assert.equal(await latestOnRegistry('@packmein/core', answering(200, body)), '0.0.2')
  assert.equal(await latestOnRegistry('@packmein/core', answering(404)), undefined)
})

test('versions compare by number, not by text', () => {
  assert.equal(isOlder('0.0.9', '0.0.10'), true)
  assert.equal(isOlder('0.1.0', '0.0.10'), false)
  assert.equal(isOlder('1.0.0', '1.0.0'), false)
  assert.throws(() => isOlder('1.0.0-beta.1', '1.0.0'), /not a plain/)
})

test('a version below the latest is refused, because latest would move backwards', async () => {
  const target = { name: '@packmein/core', version: '0.0.1' }
  await assert.rejects(
    refuseOlderThanLatest([target], async () => '0.0.2'),
    /older than 0\.0\.2/,
  )
  await refuseOlderThanLatest([target], async () => '0.0.1')
  await refuseOlderThanLatest([target], async () => undefined)
})

test('a rerun publishes only the versions the registry still lacks', async () => {
  const plan = [
    { name: '@packmein/core', version: '0.1.0', file: 'core/core.tgz' },
    { name: '@packmein/html', version: '0.1.0', file: 'html/html.tgz' },
  ]
  const published = []
  await publishMissing(
    plan,
    async (name) => name === '@packmein/core',
    ({ file }) => published.push(file),
  )
  assert.deepEqual(published, ['html/html.tgz'])
})
