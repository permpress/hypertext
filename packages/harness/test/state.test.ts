// Tests of the state read from a page: forms, dialogs, shadow trees and canvases.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test } from 'node:test'
import { compareState } from '../src/compare.ts'
import { FIXTURES_ROOT } from '../src/manifest.ts'
import { startFixtureServer } from '../src/server.ts'
import { readLiveState, readSavedState } from '../src/state.ts'
import { FIXTURE_STATE_THRESHOLDS, failedScores } from '../src/thresholds.ts'
import { BROWSER_TEST, scratchPages, serving } from './offline-helpers.ts'

const SAVED = join(FIXTURES_ROOT, 'state', 'saved.html')
const { write } = scratchPages()

test('state that the saved page holds is kept, extra state costs nothing, and none scores 1', () => {
  assert.deepEqual(compareState(['a', 'b', 'b'], ['b', 'a', 'b', 'c']), { state: 1 })
  assert.deepEqual(compareState(['a', 'b', 'b'], ['a', 'b']), { state: 2 / 3 })
  assert.deepEqual(compareState([], ['a']), { state: 1 })
})

test('the state of a live page is what its script set, in every kind', BROWSER_TEST, async () => {
  const server = await startFixtureServer()
  try {
    const state = await readLiveState(`${server.origins[0]}/state/page.html`, server.origins)
    assert.deepEqual(state.slice(0, 5), [
      'checkbox:checked',
      'value:Ada',
      'option:Large',
      'dialog:open',
      'checkbox:checked',
    ])
    assert.match(state[5] ?? '', /^canvas:[0-9a-f]{16}$/)
    assert.equal(state.length, 6)
  } finally {
    await server.close()
  }
})

test('the saved file of "state" holds all the live state', BROWSER_TEST, async () => {
  const server = await startFixtureServer()
  try {
    const url = `${server.origins[0]}/state/page.html`
    const live = await readLiveState(url, server.origins)
    const scores = compareState(live, await readSavedState(SAVED))
    assert.deepEqual(failedScores(scores, FIXTURE_STATE_THRESHOLDS), [])
    // Two reads of one page agree, canvas included.
    assert.deepEqual(await readLiveState(url, server.origins), live)
  } finally {
    await server.close()
  }
})

/** The planted changes, each of a saved file's text, that must fail the state. */
const PLANTED: Record<string, (html: string) => string> = {
  'an unchecked checkbox': (html) =>
    html.replace('<input type="checkbox" checked> I agree', '<input type="checkbox"> I agree'),
  'a changed text field': (html) => html.replace('value="Ada"', 'value="Grace"'),
  'another option selected': (html) =>
    html.replace(
      '<option>Small</option><option selected>Large</option>',
      '<option selected>Small</option><option>Large</option>',
    ),
  'a closed dialog': (html) => html.replace('<dialog open>', '<dialog>'),
  'an unchecked checkbox in the shadow tree': (html) =>
    html.replace(
      '<input type="checkbox" checked> Checked inside',
      '<input type="checkbox"> Checked inside',
    ),
  'a blank canvas': (html) =>
    html.replace(/ style="background:url\(data:image\/png;base64,[^)]*\)"/, ''),
}

for (const [what, change] of Object.entries(PLANTED))
  test(`a saved file with ${what} fails the state`, BROWSER_TEST, async () => {
    const html = await readFile(SAVED, 'utf8')
    const changed = change(html)
    assert.notEqual(changed, html, 'the change left the file as it was')
    const server = await startFixtureServer()
    try {
      const live = await readLiveState(`${server.origins[0]}/state/page.html`, server.origins)
      const scores = compareState(live, await readSavedState(await write(changed)))
      assert.ok(failedScores(scores, FIXTURE_STATE_THRESHOLDS).length > 0, `${scores.state}`)
    } finally {
      await server.close()
    }
  })

test('the value of a password field is not state', BROWSER_TEST, async () => {
  const body =
    '<input type="password" value="hunter2"><input type="hidden" value="secret"><input value="shown">'
  await serving({ body }, async (server, url) => {
    assert.deepEqual(await readLiveState(url, server.origins), ['value:shown'])
  })
})
