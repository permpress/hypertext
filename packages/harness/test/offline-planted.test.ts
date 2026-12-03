// Every remote host here ends in ".invalid", which never resolves, and the browser under test can
// connect only to the sinkhole.
import assert from 'node:assert/strict'
import { readdir } from 'node:fs/promises'
import { test } from 'node:test'
import { checkOffline } from '../src/open-offline.ts'
import { loadPlantedFaults, POSITIONS } from '../src/planted.ts'
import { BROWSER_TEST, SECRETS, saved, scratchPages } from './offline-helpers.ts'

const { check } = scratchPages()
const searched = (html: string) => check(html, { secrets: SECRETS })

test('every faulty file fails when it is opened', BROWSER_TEST, async () => {
  const names = (await readdir(saved('faulty'))).filter((name) => name.endsWith('.html'))
  assert.ok(names.length > 0)
  for (const name of names) {
    const found = await checkOffline(saved(`faulty/${name}`))
    assert.ok(
      found.some(({ kind }) => kind === name.split('.')[0]),
      name,
    )
  }
})

for (const { name, kind, detail, html } of await loadPlantedFaults()) {
  test(`a planted fault fails when it is opened: ${name}`, BROWSER_TEST, async () => {
    await Promise.all(
      Object.entries(POSITIONS).map(async ([position, plant]) => {
        const found = await searched(plant(html))
        assert.ok(
          found.some((finding) => finding.kind === kind && finding.detail.includes(detail)),
          `${position}: no ${kind} finding about "${detail}" in ${JSON.stringify(found)}`,
        )
      }),
    )
  })
}
