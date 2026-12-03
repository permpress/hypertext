// Every remote host here ends in ".invalid", which never resolves, and the browser under test can
// connect only to the sinkhole.
import assert from 'node:assert/strict'
import { createSocket } from 'node:dgram'
import { type AddressInfo, createServer } from 'node:net'
import { test } from 'node:test'
import { checkOffline } from '../src/open-offline.ts'
import { shadowTemplate } from '../src/planted.ts'
import {
  assertFound,
  BROWSER_TEST,
  framed,
  isBrowserFinding,
  POLICY,
  page,
  REFRESH,
  SECRETS,
  saved,
  scratchPages,
} from './offline-helpers.ts'

const { check } = scratchPages()

test(
  'the browser sends nothing past the sinkhole, whatever a file tries',
  BROWSER_TEST,
  async () => {
    const reached: string[] = []
    const web = createServer((socket) => {
      reached.push('TCP')
      socket.destroy()
    })
    const datagrams = createSocket('udp4').on('message', () => reached.push('UDP'))
    await new Promise<void>((done) => web.listen(0, '127.0.0.1', done))
    await new Promise<void>((done) => datagrams.bind(0, '127.0.0.1', done))
    try {
      const { port } = web.address() as AddressInfo
      const udpPort = datagrams.address().port
      const found = await check(
        page(
          `<img src="http://127.0.0.1:${port}/a"><img src="http://localhost:${port}/b">
<script>
fetch('http://fetch.invalid/').catch(() => {})
new WebSocket('ws://socket.invalid/')
new WebTransport('https://127.0.0.1:${udpPort}/').ready.catch(() => {})
const peer = new RTCPeerConnection({ iceServers: [{ urls: 'stun:127.0.0.1:${udpPort}' }] })
peer.createDataChannel('d')
peer.createOffer().then((offer) => peer.setLocalDescription(offer))
</script>`,
          '',
        ),
      )
      assert.deepEqual(reached, [])
      for (const to of [
        `127.0.0.1:${port}`,
        `localhost:${port}`,
        'fetch.invalid',
        'socket.invalid',
      ])
        assertFound(found, 'sinkhole', to)
    } finally {
      web.close()
      datagrams.close()
    }
  },
)

test('a correct file with ordinary links passes', BROWSER_TEST, async () => {
  assert.deepEqual(await checkOffline(saved('correct/page.html'), { secrets: SECRETS }), [])
})

for (const [position, pageWith] of Object.entries({ 'at the top': page, 'in a frame': framed })) {
  test(`a remote image that the policy blocks fails ${position}`, BROWSER_TEST, async () => {
    const found = await check(pageWith('<img src="http://blocked.invalid/a.png">'))
    assertFound(found, 'content security policy', 'img-src blocked http://blocked.invalid/a.png')
    assertFound(found, 'browser request', 'http://blocked.invalid/a.png')
    assert.deepEqual(
      found.filter((finding) => finding.where === 'sinkhole'),
      [],
    )
  })

  test(`a bare preconnect fails ${position}`, BROWSER_TEST, async () => {
    const found = await check(pageWith('<link rel="preconnect" href="https://early.invalid">'))
    assertFound(found, 'sinkhole', 'early.invalid:443')
  })

  test(`a remote srcset fails ${position}`, BROWSER_TEST, async () => {
    const found = await check(pageWith('<img srcset="http://set.invalid/b.png 1x">'))
    assertFound(found, 'browser request', 'http://set.invalid/b.png')
  })
}

test('a refresh tag fails', BROWSER_TEST, async () => {
  const refresh = '<meta http-equiv="refresh" content="0;url=http://refresh.invalid/">'
  const found = await check(page('', `${refresh}${POLICY}`))
  assertFound(found, 'sinkhole', 'refresh.invalid:80')
})

test('a reference placed before the policy tag fails', BROWSER_TEST, async () => {
  const found = await checkOffline(saved('faulty/load.remote-stylesheet.html'))
  assertFound(found, 'sinkhole', 'example.invalid:443')
})

test('a reference placed before the policy tag in a frame fails', BROWSER_TEST, async () => {
  const early = '<link rel="stylesheet" href="https://early.invalid/a.css">'
  const found = await check(framed('', `${early}${POLICY}`, ''))
  assertFound(found, 'sinkhole', 'early.invalid:443')
})

test('a file beside the saved one fails', BROWSER_TEST, async () => {
  const found = await check(page('<img src="sibling.png">', ''))
  assertFound(found, 'browser request', 'sibling.png')
})

// The chain lasts longer than the quiet second. Each step leaves most of that second as a margin, so
// that a busy machine does not end the run in the middle.
test('a load that follows others after the load event is seen', BROWSER_TEST, async () => {
  const chain = `<script>let step = 0
const next = () => {
  step += 1
  new Image().src = 'http://step' + step + '.invalid/'
  if (step < 25) setTimeout(next, 100)
}
addEventListener('load', next)</script>`
  assertFound(await check(page(chain, '')), 'browser request', 'http://step25.invalid/')
})

test(
  'whatever the policy blocks is reported, also without a remote address',
  BROWSER_TEST,
  async () => {
    const inline = await check(page('<script>ran()</script><p onclick="ran()">x</p>'))
    assertFound(inline, 'content security policy', 'script-src-elem blocked something in the file')
    const embedded = '<object data="data:text/plain,x"></object>'
    assertFound(await check(page(embedded)), 'content security policy', 'object-src blocked data')
  },
)

// What the browser run shows nothing of, so only the static scan fails it. A failure here means the
// browser run now sees more.
const UNSEEN_BY_BROWSER = {
  'a dns-prefetch hint': page('<link rel="dns-prefetch" href="//lookup.invalid">'),
  'a refresh in a sandboxed frame': framed(REFRESH),
  'a refresh in a shadow template': page(shadowTemplate(REFRESH)),
  'a srcset candidate that is not picked': page(
    '<img srcset="data:image/gif;base64,R0lGODlhAQABAAAAACw= 1x, http://other.invalid/b.png 3x">',
    '',
  ),
  'a manifest after the policy tag': page('<link rel="manifest" href="http://app.invalid/m">'),
  'an icon without a policy': page('<link rel="icon" href="http://icon.invalid/i.png">', ''),
  'a font in a shadow template': page(
    shadowTemplate(
      '<style>@font-face{font-family:f;src:url(http://font.invalid/f)}p{font-family:f}</style><p>x</p>',
    ),
    '',
  ),
  'a sibling file framed in a sandboxed frame': framed(
    '<iframe src="sibling.html"></iframe>',
    '',
    '',
  ),
  'a form target and a link ping, never clicked': page(
    '<form action="http://form.invalid/"><button>go</button></form><a href="#a" ping="http://ping.invalid/">x</a>',
    '',
  ),
  'a delayed refresh': page('', `${REFRESH.replace('0;', '30;')}${POLICY}`),
  'a lazy image far below': page(
    '<div style="height: 100000px"></div><img loading="lazy" src="http://lazy.invalid/a">',
    '',
  ),
}

for (const [what, html] of Object.entries(UNSEEN_BY_BROWSER)) {
  test(`only the static scan fails ${what}`, BROWSER_TEST, async () => {
    const found = await check(html)
    assert.deepEqual(found.filter(isBrowserFinding), [])
    assert.ok(found.some(({ kind }) => kind === 'load'))
  })
}
