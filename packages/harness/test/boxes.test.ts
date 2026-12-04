import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test } from 'node:test'
import { type PageBox, readLiveBoxes, readSavedBoxes } from '../src/boxes.ts'
import { compareBoxes } from '../src/compare.ts'
import { FIXTURES_ROOT } from '../src/manifest.ts'
import { startFixtureServer } from '../src/server.ts'
import {
  FIXTURE_BOX_LIMIT,
  FIXTURE_BOX_THRESHOLDS,
  failedScores,
  REAL_PAGE_BOX_LIMIT,
  REAL_PAGE_BOX_THRESHOLDS,
} from '../src/thresholds.ts'
import { BROWSER_TEST, scratchPages, serving } from './offline-helpers.ts'

const NAMES = ['text', 'shadow', 'frames', 'image', 'font', 'stylesheet']
const savedPath = (name: string) => join(FIXTURES_ROOT, name, 'saved.html')

const box = (kind: string, x: number, y: number, width: number, height: number): PageBox => ({
  kind,
  x,
  y,
  width,
  height,
})

test('a box within the limit is kept, and one past it is lost with its area', () => {
  const reference = [box('P', 0, 0, 10, 10), box('P', 0, 20, 30, 10)]
  assert.deepEqual(compareBoxes(reference, [box('P', 1, 0, 10, 10), box('P', 0, 20, 30, 10)], 1), {
    boxes: 1,
  })
  // The second paragraph moved by 2 pixels; it is three quarters of the area.
  assert.deepEqual(compareBoxes(reference, [box('P', 0, 0, 10, 10), box('P', 0, 22, 30, 10)], 1), {
    boxes: 0.25,
  })
  assert.deepEqual(compareBoxes(reference, [box('P', 0, 0, 10, 10), box('P', 0, 22, 30, 10)], 2), {
    boxes: 1,
  })
})

test('a box is matched by its kind and its place in order, and a missing box is lost', () => {
  const reference = [box('P', 0, 0, 10, 10), box('H1', 0, 20, 10, 10), box('P', 0, 40, 10, 10)]
  assert.equal(compareBoxes(reference, [box('P', 0, 0, 10, 10)], 1).boxes, 1 / 3)
  assert.equal(compareBoxes(reference, [], 1).boxes, 0)
  assert.equal(compareBoxes([], [box('P', 0, 0, 1, 1)], 1).boxes, 1)
})

test('the thresholds for fixtures want every box and those for real pages most of the area', () => {
  assert.equal(failedScores({ boxes: 0.99 }, FIXTURE_BOX_THRESHOLDS).length, 1)
  assert.deepEqual(failedScores({ boxes: 0.97 }, REAL_PAGE_BOX_THRESHOLDS), [])
  assert.equal(failedScores({ boxes: 0.96 }, REAL_PAGE_BOX_THRESHOLDS).length, 1)
  assert.ok(FIXTURE_BOX_LIMIT < REAL_PAGE_BOX_LIMIT)
})

const { write } = scratchPages()

/** The score of the saved HTML, changed by `change`, against the live page of fixture `name`. */
async function scoreOfChanged(name: string, change: (html: string) => string) {
  const html = await readFile(savedPath(name), 'utf8')
  const changed = change(html)
  assert.notEqual(changed, html, `the change left "${name}" as it was`)
  const server = await startFixtureServer()
  try {
    const live = await readLiveBoxes(`${server.origins[0]}/${name}/page.html`, server.origins)
    return compareBoxes(live, await readSavedBoxes(await write(changed)), FIXTURE_BOX_LIMIT).boxes
  } finally {
    await server.close()
  }
}

for (const name of NAMES) {
  test(`the saved file of "${name}" keeps every box`, BROWSER_TEST, async () => {
    const server = await startFixtureServer()
    try {
      const url = `${server.origins[0]}/${name}/page.html`
      const live = await readLiveBoxes(url, server.origins)
      assert.ok(live.length > 3, `${name} reads as nearly empty`)
      const scores = compareBoxes(live, await readSavedBoxes(savedPath(name)), FIXTURE_BOX_LIMIT)
      assert.deepEqual(failedScores(scores, FIXTURE_BOX_THRESHOLDS), [])
      // Two reads of one page must not differ, or the limit would have to allow for the noise.
      assert.deepEqual(await readLiveBoxes(url, server.origins), live)
    } finally {
      await server.close()
    }
  })

  test(`a shift of "${name}" by 5 pixels fails`, BROWSER_TEST, async () => {
    const score = await scoreOfChanged(name, (html) =>
      html.replace('<body>', '<body><div style="height:5px"></div>'),
    )
    assert.ok(score < 1, `the shift went unnoticed at ${score}`)
  })
}

test(
  'a box inside a frame that moves fails, and so does one that grows',
  BROWSER_TEST,
  async () => {
    const moved = await scoreOfChanged('frames', (html) =>
      html.replace('<p>Middle frame', "<p style='margin-left:10px'>Middle frame"),
    )
    assert.ok(moved < 1)
    const grown = await scoreOfChanged('frames', (html) =>
      html.replace('width="400" height="220"', 'width="400" height="260"'),
    )
    assert.ok(grown < 1)
  },
)

test('an animated page is read as the same boxes twice', BROWSER_TEST, async () => {
  const head = `<style>
    @keyframes slide { from { margin-left: 0 } to { margin-left: 120px } }
    @keyframes pulse { from { width: 100px } to { width: 200px } }
    .slides { animation: slide 0.4s forwards }
    .pulses { animation: pulse 1s infinite alternate; height: 20px; background: #888 }</style>`
  const body = '<p class="slides">Slides in</p><div class="pulses"></div>'
  await serving({ body, head }, async (server, url) => {
    const first = await readLiveBoxes(url, server.origins)
    assert.deepEqual(await readLiveBoxes(url, server.origins), first)
    const slid = first.find(({ kind }) => kind === 'P')
    // A finite animation rests at its end, an endless one at its start.
    assert.equal(slid?.x, 128)
    assert.equal(first.find(({ kind }) => kind === 'DIV')?.width, 100)
  })
})

test('a box only inside a shadow tree is measured', BROWSER_TEST, async () => {
  const body = '<div><template shadowrootmode="open"><p>Inside the shadow tree</p></template></div>'
  await serving({ body }, async (server, url) => {
    const boxes = await readLiveBoxes(url, server.origins)
    assert.ok(boxes.some(({ kind }) => kind === 'Inside the shadow tree'))
  })
})
