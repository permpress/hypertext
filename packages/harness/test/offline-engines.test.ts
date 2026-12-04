// The offline cases of `offline.test.ts` that Firefox and WebKit can answer, run in each. What an
// engine cannot see is listed in `UNOBSERVED`; a test below shows the gap so that a change in the
// engine's behaviour, which makes the run see more, fails here and updates the list.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { type CheckOptions, checkOffline } from '../src/open-offline.ts'
import { UNOBSERVED } from '../src/open-offline-engines.ts'
import {
  assertFound,
  BROWSER_TEST,
  framed,
  isBrowserFinding,
  leavesNothingBehind,
  page,
  REFRESH,
  runningProcesses,
  SECRETS,
  saved,
  scratchPages,
  withForbiddenListeners,
} from './offline-helpers.ts'

const { check } = scratchPages()
const ENGINES = ['firefox', 'webkit'] as const
const PLAIN_LINK = '<a href="http://plain.invalid/">x</a>'
const PRECONNECT = '<link rel="preconnect" href="https://early.invalid">'

for (const engine of ENGINES) {
  const open = (html: string, options: CheckOptions = {}) => check(html, { ...options, engine })

  test(`${engine}: a correct file with ordinary links passes`, BROWSER_TEST, async () => {
    const found = await checkOffline(saved('correct/page.html'), { engine, secrets: SECRETS })
    assert.deepEqual(found, [])
  })

  test(`${engine}: a file with a remote stylesheet fails`, BROWSER_TEST, async () => {
    const found = await checkOffline(saved('faulty/load.remote-stylesheet.html'), { engine })
    assertFound(found, 'sinkhole', 'example.invalid:443')
  })

  for (const [position, pageWith] of Object.entries({ 'at the top': page, 'in a frame': framed })) {
    test(
      `${engine}: a remote image that the policy blocks fails ${position}`,
      BROWSER_TEST,
      async () => {
        const found = await open(pageWith('<img src="http://blocked.invalid/a.png">'))
        assertFound(
          found,
          'content security policy',
          'img-src blocked http://blocked.invalid/a.png',
        )
        assert.deepEqual(
          found.filter((finding) => finding.where === 'sinkhole'),
          [],
        )
      },
    )

    test(`${engine}: a remote srcset fails ${position}`, BROWSER_TEST, async () => {
      const found = await open(pageWith('<img srcset="http://set.invalid/b.png 1x">'))
      assert.ok(
        found
          .filter(isBrowserFinding)
          .some(({ detail }) => detail.includes('http://set.invalid/b.png')),
      )
    })
  }

  test(`${engine}: a refresh tag fails`, BROWSER_TEST, async () => {
    const refresh = '<meta http-equiv="refresh" content="0;url=http://refresh.invalid/">'
    assertFound(await open(page('', refresh)), 'sinkhole', 'refresh.invalid:80')
  })

  test(
    `${engine}: what the policy blocks is reported without a remote address`,
    BROWSER_TEST,
    async () => {
      const found = await open(page('<script>ran()</script><p onclick="ran()">x</p>'))
      assert.ok(
        found.some(({ kind, where }) => kind === 'script' && where === 'content security policy'),
      )
    },
  )

  test(`${engine}: a secret that the page shows is found`, BROWSER_TEST, async () => {
    const found = await open(page(`<p>${SECRETS[0]}</p>`, ''), { secrets: SECRETS })
    assert.ok(found.some(({ kind, where }) => kind === 'secret' && where === 'browser page'))
  })
}

test('webkit: a bare preconnect fails', BROWSER_TEST, async () => {
  assertFound(await check(page(PRECONNECT), { engine: 'webkit' }), 'sinkhole', 'early.invalid:443')
})

// Firefox opens no connection and looks up no name for a preconnect hint, behind the sinkhole.
test(
  'firefox: a bare preconnect is not observed, so only the static scan fails it',
  BROWSER_TEST,
  async () => {
    const found = await check(page(PRECONNECT), { engine: 'firefox' })
    assert.deepEqual(found.filter(isBrowserFinding), [])
    assert.ok(found.some(({ kind }) => kind === 'load'))
  },
)

const LOOKUPS_LOGGED = {
  ...BROWSER_TEST,
  skip: BROWSER_TEST.skip || (process.platform === 'linux' && 'Firefox on Linux logs no lookup'),
}

test('firefox: a plain link is looked up, and the lookup is reported', LOOKUPS_LOGGED, async () => {
  const found = await check(page(PLAIN_LINK, ''), { engine: 'firefox' })
  assertFound(found, 'name lookup', 'plain.invalid')
})

test('firefox: a plain link behind the lookup tag is not looked up', BROWSER_TEST, async () => {
  const tag = '<meta http-equiv="x-dns-prefetch-control" content="off">'
  const found = await check(page(PLAIN_LINK, tag), { engine: 'firefox' })
  assert.deepEqual(found.filter(isBrowserFinding), [])
})

test('webkit: a plain link is not observed, and passes the browser run', BROWSER_TEST, async () => {
  const found = await check(page(PLAIN_LINK, ''), { engine: 'webkit' })
  assert.deepEqual(found.filter(isBrowserFinding), [])
})

const DNS_PREFETCH = page('<link rel="dns-prefetch" href="https://lookup.invalid">', '')

test(
  'firefox: a dns-prefetch hint is looked up, and the lookup is reported',
  LOOKUPS_LOGGED,
  async () => {
    assertFound(await check(DNS_PREFETCH, { engine: 'firefox' }), 'name lookup', 'lookup.invalid')
  },
)

// WebKit keeps no resolver log, so only the static scan fails the hint. A failure here means WebKit
// now shows more: update `UNOBSERVED`.
test('webkit: only the static scan fails a dns-prefetch hint', BROWSER_TEST, async () => {
  const found = await check(DNS_PREFETCH, { engine: 'webkit' })
  assert.deepEqual(found.filter(isBrowserFinding), [])
  assert.ok(found.some(({ kind }) => kind === 'load'))
})

// Firefox reports no request for a file beside the saved one, so only the static scan fails it.
test('webkit: a file beside the saved one fails', BROWSER_TEST, async () => {
  const found = await check(page('<img src="sibling.png">', ''), { engine: 'webkit' })
  assert.ok(found.filter(isBrowserFinding).some(({ detail }) => detail.includes('sibling.png')))
})

test('firefox: only the static scan fails a file beside the saved one', BROWSER_TEST, async () => {
  const found = await check(page('<img src="sibling.png">', ''), { engine: 'firefox' })
  assert.deepEqual(found.filter(isBrowserFinding), [])
  assert.ok(found.some(({ detail }) => detail.includes('sibling.png')))
})

// The refresh does nothing in a sandboxed frame. WebKit says so on its console; Firefox is silent.
test('webkit: a refresh in a sandboxed frame is reported', BROWSER_TEST, async () => {
  const found = await check(framed(REFRESH), { engine: 'webkit' })
  assertFound(found, 'browser page', 'meta refresh')
})

test(
  'firefox: only the static scan fails a refresh in a sandboxed frame',
  BROWSER_TEST,
  async () => {
    const found = await check(framed(REFRESH), { engine: 'firefox' })
    assert.deepEqual(found.filter(isBrowserFinding), [])
    assert.ok(found.some(({ kind }) => kind === 'load'))
  },
)

for (const engine of ENGINES) {
  // A browser that cannot start in time fails the run, and the run leaves no folder or listener.
  test(
    `${engine}: the browser sends nothing past the sinkhole, whatever a file tries`,
    BROWSER_TEST,
    async () => {
      await withForbiddenListeners(async ({ markup, destinations }) => {
        // WebKit has no switch that sends loopback to the proxy: a request to a port on this machine
        // goes there, and on Linux it hangs the load. The loopback elements are left out for it, and
        // it cannot send UDP, as the run removes the APIs that do.
        const body = engine === 'webkit' ? markup.replace(/<img[^>]*>/g, '') : markup
        const found = await check(page(body, ''), { engine })
        for (const to of destinations.filter(
          (name) => engine === 'firefox' || name.endsWith('.invalid'),
        ))
          assertFound(found, 'sinkhole', to)
      })
    },
  )

  test(
    `${engine}: a run that never falls quiet fails and leaves no browser running`,
    BROWSER_TEST,
    async () => {
      // The test builds live in Playwright's own folder. Others may run browsers of their own, so
      // only a browser that this process started counts.
      const ours = () =>
        runningProcesses().filter(
          ({ command, parent }) =>
            parent === process.pid && /ms-playwright\/(firefox|webkit)/.test(command),
        )
      const busy =
        '<script>setInterval(() => { new Image().src = "http://busy.invalid/" + Math.random() }, 100)</script>'
      await leavesNothingBehind((tempRoot) =>
        assert.rejects(check(page(busy, ''), { engine, timeLimitMs: 4000, tempRoot })),
      )
      // The browser may take a moment to be gone after its parent has closed it.
      for (let wait = 0; wait < 30 && ours().length > 0; wait += 1) await sleep(100)
      assert.deepEqual(ours(), [])
    },
  )

  test(
    `${engine}: a browser that does not start in time fails and leaves nothing`,
    BROWSER_TEST,
    async () => {
      await leavesNothingBehind((tempRoot) =>
        assert.rejects(check(page(''), { engine, timeLimitMs: 1, tempRoot })),
      )
    },
  )
}

test('every engine lists what its run cannot observe', () => {
  for (const gaps of Object.values(UNOBSERVED)) assert.ok(gaps.length > 0)
  assert.ok(UNOBSERVED.webkit.some((gap) => gap.includes('name lookups')))
  assert.ok(UNOBSERVED.chromium.some((gap) => gap.includes('name lookups')))
})
