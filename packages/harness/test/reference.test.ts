import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fillOrigins, loadFixtures } from '../src/manifest.ts'
import { htmlDocument } from '../src/planted.ts'
import { openLivePage } from '../src/reference.ts'
import { type FixtureServer, startFixtureServer } from '../src/server.ts'
import { BROWSER_TEST, leavesNothingBehind, withForbiddenListeners } from './offline-helpers.ts'

/** Runs `use` with a server whose one fixture holds a page with this body. */
async function serving(body: string, use: (server: FixtureServer, url: string) => Promise<void>) {
  const root = await mkdtemp(join(tmpdir(), 'packmein-reference-test-'))
  try {
    await mkdir(join(root, 'scratch'))
    await writeFile(join(root, 'scratch', 'page.html'), htmlDocument(body))
    const server = await startFixtureServer(root)
    try {
      await use(server, `${server.origins[0]}/scratch/page.html`)
    } finally {
      await server.close()
    }
  } finally {
    await rm(root, { recursive: true, force: true })
  }
}

test('each live fixture loads its resources from the two origins', BROWSER_TEST, async () => {
  const server = await startFixtureServer()
  try {
    for (const { name, entry, routes } of await loadFixtures()) {
      const url = `${server.origins[0]}/${name}/${entry}`
      const { shown, sent } = await openLivePage(url, server.origins)
      // The other texts of a manifest may sit in frames, which this report does not hold.
      const [first = ''] = routes.chrome.text
      assert.ok(
        shown.some(({ text }) => text.includes(first)),
        `${name} lacks "${first}"`,
      )
      for (const resource of routes.chrome.resources) {
        const address = fillOrigins(resource, server.origins)
        assert.ok(
          sent.some(({ text }) => text === address),
          `${name} did not ask for ${address}`,
        )
      }
    }
  } finally {
    await server.close()
  }
})

test('a live page cannot reach past the local origins', BROWSER_TEST, async () => {
  await withForbiddenListeners(async ({ markup, destinations }) => {
    await serving(markup, async (server, url) => {
      await leavesNothingBehind(async (tempRoot) => {
        await assert.rejects(openLivePage(url, server.origins, { tempRoot }), (error: Error) => {
          assert.match(error.message, /asked for more than the local origins/)
          for (const to of destinations) assert.ok(error.message.includes(to), error.message)
          return true
        })
      })
    })
  })
})

test('a live page that gets an error status for a resource fails', BROWSER_TEST, async () => {
  await serving('<img src="missing.png">', async (server, url) => {
    await assert.rejects(openLivePage(url, server.origins), /got 404 for .*missing\.png/)
  })
})

// Unless it is told not to, Chrome asks a server of its maker about the fields of a served form.
test('a live page with a form asks for nothing of its own', BROWSER_TEST, async () => {
  const form = '<form><input name="email" autocomplete="email"><input name="name"></form>'
  await serving(form, async (server, url) => {
    await assert.doesNotReject(openLivePage(url, server.origins))
  })
})
