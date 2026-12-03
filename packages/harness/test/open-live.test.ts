import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createServer as createHttpServer } from 'node:http'
import { type AddressInfo, createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Duplex } from 'node:stream'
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
    name: 'opens a WebSocket that is answered with an error status',
    body: "<script>new WebSocket(location.origin.replace('http', 'ws') + '/nothing')</script>",
    error: /got .*Unexpected response code: 404 for ws:.*\/nothing/,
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

/** Runs `use` with the origin of a server that never answers, or never ends what it answers. */
async function stalling(use: (origin: string) => Promise<void>) {
  const server = createHttpServer((request, response) => {
    if (request.url === '/body') response.writeHead(200).write('a part')
  })
  // A WebSocket's request to upgrade gets no answer either.
  const upgrading: Duplex[] = []
  server.on('upgrade', (_, socket) => upgrading.push(socket))
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  try {
    await use(`http://127.0.0.1:${(server.address() as AddressInfo).port}`)
  } finally {
    for (const socket of upgrading) socket.destroy()
    server.closeAllConnections()
    server.close()
  }
}

/** Expects opening to fail and to name each address as one it was still loading. */
async function assertStillLoading(opening: Promise<unknown>, addresses: RegExp[]) {
  await assert.rejects(opening, (error: Error) => {
    assert.match(error.message, /was still loading/)
    for (const address of addresses) assert.match(error.message, address)
    return true
  })
}

// One page holds every case, so that one browser shows them all.
test('a live page that still loads something fails', BROWSER_TEST, async () => {
  await stalling(async (origin) => {
    const body = `<script>
fetch('${origin}/never', { mode: 'no-cors' })
fetch('${origin}/body', { mode: 'no-cors' })
new WebSocket('${origin.replace('http', 'ws')}/socket')
onload = () => document.body.append(Object.assign(document.createElement('iframe'), { src: '${origin}/frame' }))
</script>`
    await serving({ body }, async (server, url) => {
      const opening = openLivePage(url, [...server.origins, origin])
      await assertStillLoading(opening, [/\/never/, /\/body/, /\/socket/, /\/frame/])
    })
  })
})

// The page is never told that a worker's script has loaded, nor what the worker loads.
test('a live page that starts a dedicated or shared worker fails', BROWSER_TEST, async () => {
  const body = `<script>
new Worker('dedicated.js')
new SharedWorker('shared.js')
new Worker(URL.createObjectURL(new Blob(['fetch(location.origin + "/missing.txt")'])))
</script>`
  await serving({ body }, async (server, url) => {
    const opening = openLivePage(url, server.origins)
    await assertStillLoading(opening, [/dedicated\.js/, /shared\.js/, /blob:/])
  })
})

test('a live page whose frame alone names an icon opens', BROWSER_TEST, async () => {
  const body = `<iframe srcdoc="<link rel='icon' href='data:,'>"></iframe>`
  await serving({ body }, async (server, url) => {
    await assert.doesNotReject(openLivePage(url, server.origins))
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
