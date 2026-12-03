import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { compare } from '../src/compare.ts'
import { FIXTURES_ROOT, loadManifest } from '../src/manifest.ts'
import { checkOffline } from '../src/open-offline.ts'
import { readSavedText } from '../src/reference.ts'
import { FIXTURE_THRESHOLDS, failedScores, REAL_PAGE_THRESHOLDS } from '../src/thresholds.ts'
import { BROWSER_TEST } from './offline-helpers.ts'

// The fixtures with a hand-written saved file: the others need an embedded resource or a frame.
const SAVED_FIXTURES = ['text', 'shadow']

test('equal texts score 1 on every measure', () => {
  assert.deepEqual(compare(['a b', 'c'], ['a', 'b c']), { kept: 1, extra: 1, order: 1 })
  assert.deepEqual(compare([], []), { kept: 1, extra: 1, order: 1 })
})

test('lost words lower kept, and added words lower extra', () => {
  assert.deepEqual(compare(['one two three four'], ['one two']), { kept: 0.5, extra: 1, order: 1 })
  assert.deepEqual(compare(['one two'], ['one two three four']), { kept: 1, extra: 0.5, order: 1 })
})

test('the same words in another order lower only order', () => {
  const scores = compare(['one two three four'], ['three four one two'])
  assert.equal(scores.kept, 1)
  assert.equal(scores.extra, 1)
  assert.equal(scores.order, 0.5)
})

test('a repeated word counts as often as both texts have it', () => {
  assert.equal(compare(['go go go'], ['go']).kept, 1 / 3)
  assert.equal(compare(['go'], ['go go go']).extra, 1 / 3)
})

test('a saved text with none of the words scores 0, and 1 when nothing was to be kept', () => {
  assert.deepEqual(compare(['one'], ['two']), { kept: 0, extra: 0, order: 0 })
  assert.deepEqual(compare([], ['two']), { kept: 1, extra: 0, order: 1 })
})

test('fixture thresholds fail any loss, real page thresholds allow a little noise', () => {
  const scores = { kept: 0.996, extra: 0.995, order: 0.99 }
  assert.equal(failedScores(scores, FIXTURE_THRESHOLDS).length, 3)
  assert.deepEqual(failedScores(scores, REAL_PAGE_THRESHOLDS), [])
  assert.match(
    failedScores({ kept: 0.9, extra: 1, order: 1 }, REAL_PAGE_THRESHOLDS)[0] ?? '',
    /kept/,
  )
})

for (const name of SAVED_FIXTURES) {
  const saved = join(FIXTURES_ROOT, name, 'saved.html')

  test(
    `the saved file of "${name}" passes the offline check and every score`,
    BROWSER_TEST,
    async () => {
      assert.deepEqual(await checkOffline(saved), [])
      const { routes } = await loadManifest(name)
      const scores = compare(routes.chrome.text, await readSavedText(saved))
      assert.deepEqual(failedScores(scores, FIXTURE_THRESHOLDS), [])
    },
  )

  test(`deleting each paragraph of "${name}" fails a score`, BROWSER_TEST, async () => {
    const { routes } = await loadManifest(name)
    const html = await readFile(saved, 'utf8')
    const folder = await mkdtemp(join(tmpdir(), 'packmein-compare-test-'))
    try {
      for (const paragraph of routes.chrome.text) {
        const without = html.replace(new RegExp(`<(p|li|h1)>${paragraph}</\\1>\\n?`), '')
        assert.notEqual(without, html, `"${paragraph}" is not in a p, li or h1 of the file`)
        const file = join(folder, 'without.html')
        await writeFile(file, without)
        const failed = failedScores(
          compare(routes.chrome.text, await readSavedText(file)),
          FIXTURE_THRESHOLDS,
        )
        assert.ok(failed.length > 0, `deleting "${paragraph}" went unnoticed`)
      }
    } finally {
      await rm(folder, { recursive: true, force: true })
    }
  })
}

test('text that is present but hidden, extra, or moved fails', BROWSER_TEST, async () => {
  const { routes } = await loadManifest('text')
  const html = await readFile(join(FIXTURES_ROOT, 'text', 'saved.html'), 'utf8')
  const folder = await mkdtemp(join(tmpdir(), 'packmein-compare-test-'))
  const scoresOf = async (changed: string) => {
    const file = join(folder, 'changed.html')
    await writeFile(file, changed)
    return compare(routes.chrome.text, await readSavedText(file))
  }
  try {
    const hidden = await scoresOf(html.replace('<p>A paper', '<p hidden>A paper'))
    assert.ok(hidden.kept < 1, 'hidden text still counted as kept')
    const extra = await scoresOf(
      html.replace('</body>', '<p>A sentence that was never there.</p></body>'),
    )
    assert.ok(extra.extra < 1, 'extra text went unnoticed')
    const moved = await scoresOf(
      html
        .replace('<h1>Field notes on paper boats</h1>', '')
        .replace('</body>', '<h1>Field notes on paper boats</h1></body>'),
    )
    assert.equal(moved.kept, 1)
    assert.ok(moved.order < 1, 'moved text went unnoticed')
  } finally {
    await rm(folder, { recursive: true, force: true })
  }
})
