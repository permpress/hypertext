import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test } from 'node:test'
import { fixtureAssets } from '../src/assets.ts'
import { FIXTURES_ROOT } from '../src/manifest.ts'

test('every committed image and font is exactly what the code draws', async () => {
  for (const [path, bytes] of Object.entries(fixtureAssets()))
    assert.ok(bytes.equals(await readFile(join(FIXTURES_ROOT, path))), path)
})
