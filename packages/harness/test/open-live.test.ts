import assert from 'node:assert/strict'
import { createServer as createHttpServer } from 'node:http'
import { type AddressInfo, createServer } from 'node:net'
import { test } from 'node:test'
import { fillOrigins, loadFixtures } from '../src/manifest.ts'
import { openLivePage } from '../src/open-live.ts'
import { htmlDocument } from '../src/planted.ts'
import { startFixtureServer } from '../src/server.ts'
import {
  assertStillLoading,
  BROWSER_TEST,
  leavesNothingBehind,
  serving,
  stalling,
  withForbiddenListeners,
} from './offline-helpers.ts'

test('each live fixture loads its resources from the two origins', BROWSER_TEST, async () => {
  const server = await startFixtureServer()
  try {
    for (const { name, entry, routes } of await loadFixtures()) {
      const url = `${server.origins[0]}/${name}/${entry}`
      const { shown, sent } = await openLivePage(url, server.origins)
      assert.ok(routes.chrome.text.length > 0, `${name} names no text`)
      for (const text of routes.chrome.text)
        assert.ok(
          shown.some((reading) => reading.text.includes(text)),
          `${name} lacks "${text}"`,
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

/** Expects opening to fail for each attempt to reach past the local origins, made by `markup`. */
async function assertCannotReach(pageWith: (markup: string) => Parameters<typeof serving>[0]) {
  await withForbiddenListeners(async ({ markup, destinations }) => {
    await serving(pageWith(markup), async (server, url) => {
      await leavesNothingBehind(async (tempRoot) => {
        await assert.rejects(openLivePage(url, server.origins, { tempRoot }), (error: Error) => {
          assert.match(error.message, /asked for more than the local origins/)
          for (const to of destinations) assert.ok(error.message.includes(to), error.message)
          return true
        })
      })
    })
  })
}

test('a live page cannot reach past the local origins', BROWSER_TEST, async () => {
  await assertCannotReach((markup) => ({ body: markup }))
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

// A 1 by 1 pixel image.
const GIF = Buffer.from('R0lGODlhAQABAAAAACw=', 'base64')

const OTHER_ORIGIN_FRAME = '<iframe src="{{ORIGIN_B}}/scratch/inside.html"></iframe>'

test(
  'a live page whose frame on the other origin gets an error status fails',
  BROWSER_TEST,
  async () => {
    const files = { 'inside.html': htmlDocument('<img src="missing.png">') }
    await serving({ body: OTHER_ORIGIN_FRAME, files }, async (server, url) => {
      await assert.rejects(openLivePage(url, server.origins), /got 404 for .*missing\.png/)
    })
    const lost = '<iframe src="{{ORIGIN_B}}/scratch/nothing.html"></iframe>'
    await serving({ body: lost }, async (server, url) => {
      await assert.rejects(openLivePage(url, server.origins), /got 404 for .*nothing\.html/)
    })
  },
)

test(
  'a live page whose frame on the other origin still loads something fails',
  BROWSER_TEST,
  async () => {
    await stalling(async (origin) => {
      const script = `<script>
fetch('${origin}/never', { mode: 'no-cors' })
fetch('${origin}/body', { mode: 'no-cors' })
</script>`
      const files = { 'inside.html': htmlDocument(script) }
      await serving({ body: OTHER_ORIGIN_FRAME, files }, async (server, url) => {
        const opening = openLivePage(url, [...server.origins, origin])
        await assertStillLoading(opening, [/\/never/, /\/body/])
      })
    })
  },
)

test('a frame on the other origin cannot reach past the local origins', BROWSER_TEST, async () => {
  await assertCannotReach((markup) => ({
    body: OTHER_ORIGIN_FRAME,
    files: { 'inside.html': htmlDocument(markup) },
  }))
})

const REGISTER = (script: string) =>
  `<script>navigator.serviceWorker.register('${script}')</script>`

test('a live page whose service worker fails fails', BROWSER_TEST, async () => {
  const cases = [
    {
      name: 'its script is missing',
      body: REGISTER('missing-worker.js'),
      error: /got 404 for .*missing-worker\.js/,
    },
    {
      name: 'it imports a missing script',
      body: REGISTER('imports.js'),
      files: { 'imports.js': "importScripts('nothing.js')" },
      error: /got .*nothing\.js.* failed to load/,
    },
    {
      name: 'it loads a missing file',
      body: REGISTER('loads.js'),
      files: { 'loads.js': "fetch('/scratch/nothing.txt')" },
      error: /got 404 for .*nothing\.txt/,
    },
  ]
  for (const { name, body, files, error } of cases)
    await serving({ body, files: files ?? {} }, async (server, url) => {
      await assert.rejects(openLivePage(url, server.origins), error, name)
    })
})

test(
  'a live page with a service worker that loads nothing but itself opens',
  BROWSER_TEST,
  async () => {
    const files = { 'quiet.js': '1' }
    await serving({ body: REGISTER('quiet.js'), files }, async (server, url) => {
      await assert.doesNotReject(openLivePage(url, server.origins))
    })
  },
)

test('a live page whose worklet fails to load fails', BROWSER_TEST, async () => {
  const body = "<script>CSS.paintWorklet.addModule('missing-worklet.js')</script>"
  await serving({ body }, async (server, url) => {
    await assert.rejects(openLivePage(url, server.origins), /got 404 for .*missing-worklet\.js/)
  })
})

test(
  'a frame on the other origin does not end the wait for the page to load',
  BROWSER_TEST,
  async () => {
    // The frame is loaded long before this image, whose server answers late.
    const slow = createHttpServer((_, response) => {
      setTimeout(() => response.writeHead(200, { 'content-type': 'image/gif' }).end(GIF), 2500)
    })
    await new Promise<void>((done) => slow.listen(0, '127.0.0.1', done))
    const origin = `http://127.0.0.1:${(slow.address() as AddressInfo).port}`
    try {
      const body = `${OTHER_ORIGIN_FRAME}<img src="${origin}/slow.gif" alt="">`
      const files = { 'inside.html': htmlDocument('<p>Inside</p>') }
      await serving({ body, files }, async (server, url) => {
        await assert.doesNotReject(openLivePage(url, [...server.origins, origin]))
      })
    } finally {
      slow.closeAllConnections()
      slow.close()
    }
  },
)
