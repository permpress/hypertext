// The first end-to-end test: the walker reads the live "text" fixture in Chrome, in an isolated
// world, and the packer and verifier turn its records into a file that scores like the
// hand-written one.
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { readLiveBoxes, readSavedBoxes } from '../src/boxes.ts'
import {
  compare,
  compareBoxes,
  comparePixels,
  compareResources,
  compareState,
} from '../src/compare.ts'
import { compareSize, readOutputSize } from '../src/cost.ts'
import { evaluateInChrome } from '../src/in-chrome.ts'
import { FIXTURES_ROOT, loadManifest } from '../src/manifest.ts'
import { checkOffline } from '../src/open-offline.ts'
import { readLivePixels, readSavedPixels } from '../src/pixels.ts'
import { readLiveText, readSavedText } from '../src/reference.ts'
import { readLiveResources, readSavedResources } from '../src/resources.ts'
import { startFixtureServer } from '../src/server.ts'
import { readLiveState, readSavedState } from '../src/state.ts'
import {
  FIXTURE_BOX_LIMIT_PX,
  FIXTURE_BOX_THRESHOLDS,
  FIXTURE_PIXEL_THRESHOLDS,
  FIXTURE_PIXEL_TOLERANCE,
  FIXTURE_RESOURCE_THRESHOLDS,
  FIXTURE_SIZE_THRESHOLDS,
  FIXTURE_STATE_THRESHOLDS,
  FIXTURE_THRESHOLDS,
  failedScores,
} from '../src/thresholds.ts'
import { BROWSER_TEST } from './offline-helpers.ts'
import {
  bytesOf,
  installScript,
  type RunResult,
  randomHookName,
  runExpression,
} from './snapshot-helpers.ts'

const SLOW_BROWSER_TEST = { ...BROWSER_TEST, timeout: 300_000 }
const WORLD = 'packmein-walker'

let folder = ''
before(async () => {
  folder = await mkdtemp(join(tmpdir(), 'pm-snapshot-'))
})
after(() => rm(folder, { recursive: true, force: true }))

/** Every measure of the harness, for the file at `path` against the live page at `url`. */
async function scoresOf(path: string, live: Awaited<ReturnType<typeof readLiveMeasures>>) {
  const [text, resources, boxes, pixels, state] = await Promise.all([
    readSavedText(path),
    readSavedResources(path),
    readSavedBoxes(path),
    readSavedPixels(path),
    readSavedState(path),
  ])
  return {
    text: compare(live.text, text),
    resources: compareResources(live.resources, resources),
    boxes: compareBoxes(live.boxes, boxes, FIXTURE_BOX_LIMIT_PX),
    pixels: comparePixels(live.pixels, pixels, FIXTURE_PIXEL_TOLERANCE),
    state: compareState(live.state, state),
    size: compareSize(0, await readOutputSize(path)),
  }
}

async function readLiveMeasures(url: string, origins: readonly string[]) {
  const [text, resources, boxes, pixels, state] = await Promise.all([
    readLiveText(url, origins),
    readLiveResources(url, origins),
    readLiveBoxes(url, origins),
    readLivePixels(url, origins),
    readLiveState(url, origins),
  ])
  return { text, resources, boxes, pixels, state }
}

test(
  'the file that the bundle makes of the text fixture scores like the hand-written one',
  SLOW_BROWSER_TEST,
  async () => {
    const server = await startFixtureServer()
    try {
      const url = `${server.origins[0]}/text/page.html`
      const hook = randomHookName()
      const [result] = (await evaluateInChrome([runExpression(hook)], {
        url,
        localOrigins: server.origins,
        earlyScripts: [{ source: installScript('isolated-world', hook), worldName: WORLD }],
        world: WORLD,
      })) as [RunResult]

      const path = join(folder, 'text.html')
      await writeFile(path, bytesOf(result))
      assert.deepEqual(await checkOffline(path), [])

      const live = await readLiveMeasures(url, server.origins)
      const made = await scoresOf(path, live)
      const handWritten = await scoresOf(join(FIXTURES_ROOT, 'text', 'saved.html'), live)
      assert.deepEqual(failedScores(made.text, FIXTURE_THRESHOLDS), [])
      assert.deepEqual(failedScores(made.resources, FIXTURE_RESOURCE_THRESHOLDS), [])
      assert.deepEqual(failedScores(made.boxes, FIXTURE_BOX_THRESHOLDS), [])
      assert.deepEqual(failedScores(made.pixels, FIXTURE_PIXEL_THRESHOLDS), [])
      assert.deepEqual(failedScores(made.state, FIXTURE_STATE_THRESHOLDS), [])
      assert.deepEqual(failedScores(made.size, FIXTURE_SIZE_THRESHOLDS), [])
      assert.deepEqual(made, handWritten)

      const expected = (await loadManifest('text')).routes.page
      assert.equal(result.report.status, 'complete')
      assert.equal(result.report.route, 'page')
      assert.deepEqual(result.report.resources, expected.resources)
      assert.deepEqual(result.report.losses, expected.losses)
      assert.equal(result.report.getters, 'isolated')
      assert.equal('flags' in result.report, false)
    } finally {
      await server.close()
    }
  },
)
