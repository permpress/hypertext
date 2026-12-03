// Every remote host here ends in ".invalid", which never resolves, and the browser under test can
// connect only to the sinkhole.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createSocket } from 'node:dgram'
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { type AddressInfo, createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { checkOffline } from '../src/open-offline.ts'
import type { Finding } from '../src/scan.ts'

const BROWSER = { timeout: 120_000 }
const POLICY = `<meta http-equiv="content-security-policy" content="default-src 'none'; img-src data:; media-src data:; font-src data:; style-src 'unsafe-inline' data:; frame-src 'self' data:; base-uri 'none'; form-action 'none'">`

const page = (body: string, head = POLICY) =>
  `<!doctype html><html><head><meta charset="utf-8">${head}</head><body>${body}</body></html>`
const attributeValue = (text: string) => text.replaceAll('&', '&amp;').replaceAll('"', '&quot;')
const framed = (body: string) =>
  page(`<iframe sandbox="" srcdoc="${attributeValue(page(body))}"></iframe>`)

let scratch = ''
before(async () => {
  scratch = await mkdtemp(join(tmpdir(), 'packmein-offline-test-'))
})
after(() => rm(scratch, { recursive: true, force: true }))

let written = 0
async function check(html: string, options?: { timeLimitMs: number }): Promise<Finding[]> {
  written += 1
  const path = join(scratch, `${written}.html`)
  await writeFile(path, html)
  return checkOffline(path, options)
}

function assertFound(found: Finding[], where: string, detail: string): void {
  assert.ok(
    found.some((finding) => finding.where === where && finding.detail.includes(detail)),
    `no finding at "${where}" about "${detail}" in ${JSON.stringify(found)}`,
  )
}

test('the browser sends nothing past the sinkhole, whatever a file tries', BROWSER, async () => {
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
    const udp = datagrams.address().port
    const found = await check(
      page(
        `<img src="http://127.0.0.1:${port}/a"><img src="http://localhost:${port}/b">
<script>
fetch('http://fetch.invalid/').catch(() => {})
new WebSocket('ws://socket.invalid/')
new WebTransport('https://127.0.0.1:${udp}/').ready.catch(() => {})
const peer = new RTCPeerConnection({ iceServers: [{ urls: 'stun:127.0.0.1:${udp}' }] })
peer.createDataChannel('d')
peer.createOffer().then((offer) => peer.setLocalDescription(offer))
</script>`,
        '',
      ),
    )
    assert.deepEqual(reached, [])
    for (const to of [`127.0.0.1:${port}`, `localhost:${port}`, 'fetch.invalid', 'socket.invalid'])
      assertFound(found, 'sinkhole', to)
  } finally {
    web.close()
    datagrams.close()
  }
})

test('a correct file with ordinary links passes', BROWSER, async () => {
  const correct = fileURLToPath(new URL('../files/correct/page.html', import.meta.url))
  assert.deepEqual(await checkOffline(correct), [])
})

for (const [position, plant] of Object.entries({ 'at the top': page, 'in a frame': framed })) {
  test(`a remote image that the policy blocks fails ${position}`, BROWSER, async () => {
    const found = await check(plant('<img src="http://blocked.invalid/a.png">'))
    assertFound(found, 'content security policy', 'img-src blocked http://blocked.invalid/a.png')
    assertFound(found, 'browser request', 'http://blocked.invalid/a.png')
    assert.deepEqual(
      found.filter((finding) => finding.where === 'sinkhole'),
      [],
    )
  })

  test(`a bare preconnect fails ${position}`, BROWSER, async () => {
    const found = await check(plant('<link rel="preconnect" href="https://early.invalid">'))
    assertFound(found, 'sinkhole', 'early.invalid:443')
  })

  test(`a remote srcset fails ${position}`, BROWSER, async () => {
    const found = await check(plant('<img srcset="http://set.invalid/b.png 1x">'))
    assertFound(found, 'browser request', 'http://set.invalid/b.png')
  })
}

test('a refresh tag fails', BROWSER, async () => {
  const refresh = '<meta http-equiv="refresh" content="0;url=http://refresh.invalid/">'
  const found = await check(page('', `${refresh}${POLICY}`))
  assertFound(found, 'sinkhole', 'refresh.invalid:80')
})

test('a reference placed before the policy tag fails', BROWSER, async () => {
  const early = '<link rel="stylesheet" href="http://before.invalid/a.css">'
  const found = await check(page('', `${early}${POLICY}`))
  assertFound(found, 'sinkhole', 'before.invalid:80')
})

test('a file beside the saved one fails', BROWSER, async () => {
  const found = await check(page('<img src="sibling.png">', ''))
  assertFound(found, 'browser request', 'sibling.png')
})

// Chrome behind a proxy looks no name up early, and it runs no refresh in a sandboxed frame. Only
// the static scan reports these. A failure here means the browser run now sees more.
test('a dns-prefetch hint and a refresh in a frame are not observed', BROWSER, async () => {
  const hint = '<link rel="dns-prefetch" href="//lookup.invalid">'
  const refresh = '<meta http-equiv="refresh" content="0;url=http://inner.invalid/">'
  assert.deepEqual(await check(page(hint)), [])
  assert.deepEqual(await check(framed(refresh)), [])
})

/** The commands of running processes that name `folder`; each browser process names its profile. */
const processesNaming = (folder: string) =>
  execFileSync('ps', ['-A', '-ww', '-o', 'command='], { encoding: 'utf8', maxBuffer: 2 ** 26 })
    .split('\n')
    .filter((command) => command.includes(folder))

/** Runs `use` with a new folder for temporary files, then expects it empty and no process on it. */
async function leavesNothingBehind(use: () => Promise<void>): Promise<void> {
  // Chrome puts a socket under this folder, and Linux limits the length of a socket's path.
  const folder = await mkdtemp(join(tmpdir(), 'pm-'))
  const usual = process.env.TMPDIR
  process.env.TMPDIR = folder
  try {
    await use()
  } finally {
    if (usual === undefined) delete process.env.TMPDIR
    else process.env.TMPDIR = usual
  }
  assert.deepEqual(await readdir(folder), [])
  assert.deepEqual(processesNaming(folder), [])
  await rm(folder, { recursive: true })
}

test('a browser that stops answering fails in time and leaves nothing', BROWSER, async () => {
  const endless = page('<script>for (;;) {}</script>', '')
  await leavesNothingBehind(() =>
    assert.rejects(check(endless, { timeLimitMs: 5000 }), /did not finish within 5000 ms/),
  )
})

test('a file that cannot be opened fails and leaves nothing', BROWSER, async () => {
  await leavesNothingBehind(() =>
    assert.rejects(checkOffline(join(scratch, 'absent.html')), /could not open/),
  )
})
