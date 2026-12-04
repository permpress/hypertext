import assert from 'node:assert/strict'
import { test } from 'node:test'
import { findUnpublished, isOnRegistry } from '../release.mjs'

const core = { directory: 'core', manifest: { name: '@packmein/core', version: '0.1.0' } }
const harness = { directory: 'harness', manifest: { name: '@packmein/harness', private: true } }
const answering = (status) => async () => ({ status })

test('a version the registry lacks is to be published', async () => {
  const found = await findUnpublished([core, harness], async () => false)
  assert.deepEqual(found, [{ name: '@packmein/core', version: '0.1.0', directory: 'core' }])
})

test('a merge with no new version publishes nothing', async () => {
  assert.deepEqual(await findUnpublished([core, harness], async () => true), [])
})

test('a package outside the publish list is never looked up', async () => {
  const asked = []
  await findUnpublished([core, harness], async (name) => asked.push(name) && false)
  assert.deepEqual(asked, ['@packmein/core'])
})

test('the registry is asked about the exact scoped version', async () => {
  let url
  await isOnRegistry('@packmein/core', '0.1.0', async (asked) => {
    url = asked
    return { status: 200 }
  })
  assert.equal(url, 'https://registry.npmjs.org/@packmein%2Fcore/0.1.0')
})

test('200 means published and 404 means not published', async () => {
  assert.equal(await isOnRegistry('@packmein/core', '0.1.0', answering(200)), true)
  assert.equal(await isOnRegistry('@packmein/core', '0.1.0', answering(404)), false)
})

test('any other answer stops the release instead of guessing', async () => {
  for (const status of [429, 500, 503])
    await assert.rejects(isOnRegistry('@packmein/core', '0.1.0', answering(status)), /answered/)
})
