// Tests of the size, time and memory that a saved file costs.
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { pathToFileURL } from 'node:url'
import { compareSize, measured, readOutputSize } from '../src/cost.ts'
import { FIXTURES_ROOT } from '../src/manifest.ts'
import { watchIsolated } from '../src/open-offline.ts'
import { readLiveResources } from '../src/resources.ts'
import { startFixtureServer } from '../src/server.ts'
import { FIXTURE_SIZE_THRESHOLDS, failedScores } from '../src/thresholds.ts'
import { BROWSER_TEST, scratchPages } from './offline-helpers.ts'

const { write } = scratchPages()
const savedPath = (name: string) => join(FIXTURES_ROOT, name, 'saved.html')

test('the size budget is 1.6 times the unique resource bytes plus the markup', () => {
  // The budget is 1.6 * 1000 + 400 = 2000 bytes.
  const size = (outputBytes: number) => compareSize(1000, { outputBytes, markupBytes: 400 })
  assert.deepEqual(size(2000), { size: 1 })
  assert.deepEqual(size(2001), { size: 2000 / 2001 })
  assert.equal(failedScores(size(2001), FIXTURE_SIZE_THRESHOLDS).length, 1)
})

test('markup is the file without the bytes of its data addresses', async () => {
  const html = '<p>one</p><img src="data:image/png;base64,AAAAAAAAAAAAAAAA">'
  const path = await write(html)
  const { outputBytes, markupBytes } = await readOutputSize(path)
  assert.equal(outputBytes, Buffer.byteLength(html))
  assert.equal(markupBytes, Buffer.byteLength('<p>one</p><img src="data:">'))
})

for (const name of ['image', 'font']) {
  test(`the saved file of "${name}" is within its size budget`, BROWSER_TEST, async () => {
    const server = await startFixtureServer()
    try {
      const live = await readLiveResources(`${server.origins[0]}/${name}/page.html`, server.origins)
      assert.ok(live.uniqueBytes > 0, `${name} loaded no resource bytes`)
      const scores = compareSize(live.uniqueBytes, await readOutputSize(savedPath(name)))
      assert.deepEqual(failedScores(scores, FIXTURE_SIZE_THRESHOLDS), [])
    } finally {
      await server.close()
    }
  })
}

test('a resource embedded twice goes past the size limit', BROWSER_TEST, async () => {
  const html = await readFile(savedPath('image'), 'utf8')
  const image = /<img [^>]*>/.exec(html)?.[0] ?? ''
  assert.notEqual(image, '')
  // The same image twice, as a careless writer might write it.
  const twice = html.replace(image, `${image}${image}`)
  const server = await startFixtureServer()
  try {
    const live = await readLiveResources(`${server.origins[0]}/image/page.html`, server.origins)
    const scores = compareSize(live.uniqueBytes, await readOutputSize(await write(twice)))
    assert.ok(failedScores(scores, FIXTURE_SIZE_THRESHOLDS).length > 0, `${scores.size}`)
  } finally {
    await server.close()
  }
})

test('memory that cannot be read is missing and not zero', async () => {
  const run = await measured('no-process-has-this', async () => 7, 'no-such-ps-command')
  assert.equal(run.result, 7)
  assert.equal(run.peakMemoryBytes, undefined)
  assert.ok(run.milliseconds >= 0)
})

test('time and peak memory of opening each fixture are recorded', BROWSER_TEST, async (t) => {
  const tempRoot = await mkdtemp(join(tmpdir(), 'packmein-cost-test-'))
  try {
    for (const name of ['text', 'frames', 'image', 'state']) {
      const url = pathToFileURL(savedPath(name)).href
      const run = await measured(tempRoot, () => watchIsolated(url, { tempRoot }), 'ps')
      assert.ok(run.milliseconds > 0)
      // The memory may be unreadable where `ps` differs; then it must say so and not read as zero.
      // Where `ps` is known to work, the memory must be read: a quiet failure would record nothing.
      if (process.platform === 'darwin' || process.platform === 'linux')
        assert.ok((run.peakMemoryBytes ?? 0) > 1_000_000, `${name}: no memory was read`)
      const megabytes =
        run.peakMemoryBytes === undefined
          ? 'missing'
          : `${Math.round(run.peakMemoryBytes / 1e6)} MB`
      t.diagnostic(`${name}: ${Math.round(run.milliseconds)} ms, peak ${megabytes}`)
    }
  } finally {
    await rm(tempRoot, { recursive: true, force: true })
  }
})
