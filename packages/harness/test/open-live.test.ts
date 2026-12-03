import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { type AddressInfo, createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fillOrigins, loadFixtures } from '../src/manifest.ts'
import { openLivePage } from '../src/open-live.ts'
import { htmlDocument } from '../src/planted.ts'
import { type FixtureServer, startFixtureServer } from '../src/server.ts'
import { BROWSER_TEST, leavesNothingBehind, withForbiddenListeners } from './offline-helpers.ts'

/** Runs `use` with a server whose one fixture holds a page with this body and head. */
async function serving(
  { body, head = '' }: { body: string; head?: string | undefined },
  use: (server: FixtureServer, url: string) => Promise<void>,
) {
  const root = await mkdtemp(join(tmpdir(), 'packmein-open-live-test-'))
  try {
    await mkdir(join(root, 'scratch'))
    await writeFile(join(root, 'scratch', 'page.html'), htmlDocument(body, head))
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
      const [first] = routes.chrome.text
      assert.ok(first, `${name} names no text`)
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
    // The report lacks what a frame of the other origin asks for, so the server is asked.
    for (const path of ['/frames/middle.html', '/frames/inner.html'])
      assert.ok(server.requestedPaths().includes(path), `no frame asked for ${path}`)
  } finally {
    await server.close()
  }
})

test('a live page cannot reach past the local origins', BROWSER_TEST, async () => {
  await withForbiddenListeners(async ({ markup, destinations }) => {
    await serving({ body: markup }, async (server, url) => {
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

const NAVIGATES_LATER = `<script>
if (!location.search) onload = () => setTimeout(() => location.replace('?next'), 100)
</script>`
const NO_SCRIPTS = `<meta http-equiv="content-security-policy" content="script-src 'none'">`

const NOT_WHOLE = [
  {
    name: 'gets an error status for a resource',
    body: '<img src="missing.png">',
    error: /got 404 for .*missing\.png/,
  },
  {
    name: 'asks for its own icon in an image, and gets none',
    body: '<img src="/favicon.ico">',
    error: /got 404 for .*favicon\.ico/,
  },
  {
    name: 'declares an icon that the server lacks',
    body: '',
    head: '<link rel="shortcut ICON" href="/favicon.ico">',
    error: /got 404 for .*favicon\.ico/,
  },
  {
    name: 'has a script that its own policy blocks',
    body: '<script>1</script>',
    head: NO_SCRIPTS,
    error: /got script-src.* blocked/,
  },
  {
    name: 'goes to another document after it has loaded',
    body: NAVIGATES_LATER,
    error: /was replaced by .*page\.html\?next/,
  },
]

for (const { name, body, head, error } of NOT_WHOLE) {
  test(`a live page that ${name} fails`, BROWSER_TEST, async () => {
    await serving({ body, head }, async (server, url) => {
      await assert.rejects(openLivePage(url, server.origins), error)
    })
  })
}

test('a live page whose load fails without a status fails', BROWSER_TEST, async () => {
  // A server that is closed at once leaves a port where nothing listens.
  const closed = createServer()
  await new Promise<void>((done) => closed.listen(0, '127.0.0.1', done))
  const { port } = closed.address() as AddressInfo
  await new Promise((done) => closed.close(done))
  const nobody = `http://127.0.0.1:${port}`
  await serving({ body: `<img src="${nobody}/a.png">` }, async (server, url) => {
    await assert.rejects(
      openLivePage(url, [...server.origins, nobody]),
      /got net::ERR_.* for .*a\.png/,
    )
  })
})

test('a live page that cancels a load of its own opens', BROWSER_TEST, async () => {
  const body = `<script>
const stop = new AbortController()
fetch('page.html', { signal: stop.signal }).catch(() => {})
stop.abort()
</script>`
  await serving({ body }, async (server, url) => {
    await assert.doesNotReject(openLivePage(url, server.origins))
  })
})

// Unless it is told not to, Chrome asks a server of its maker about the fields of a served form.
test('a live page with a form asks for nothing of its own', BROWSER_TEST, async () => {
  const form = '<form><input name="email" autocomplete="email"><input name="name"></form>'
  await serving({ body: form }, async (server, url) => {
    await assert.doesNotReject(openLivePage(url, server.origins))
  })
})
