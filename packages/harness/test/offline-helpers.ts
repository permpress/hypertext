// What the test files of the offline check and of live pages share. Every remote host in their pages
// ends in ".invalid", which never resolves. The browser under test can connect only to the sinkhole,
// which passes on nothing but the local origins that a test of a live page names.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createSocket } from 'node:dgram'
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { createServer as createHttpServer } from 'node:http'
import { type AddressInfo, createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Duplex } from 'node:stream'
import { after, before } from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  BROWSER_SIGNALS,
  type BrowserSignal,
  type CheckOptions,
  checkOffline,
} from '../src/open-offline.ts'
import { frame, htmlDocument, PLANTED_SECRET } from '../src/planted.ts'
import type { Finding } from '../src/scan.ts'
import { type FixtureServer, startFixtureServer } from '../src/server.ts'

/**
 * For a test that starts Chrome. Node runs it; Bun, which runs one file after another, skips it, and
 * starts Chrome only in the test of the browser's pipes.
 */
export const BROWSER_TEST = {
  timeout: 120_000,
  skip: 'bun' in process.versions && 'Node runs the browser tests',
}
export const POLICY = `<meta http-equiv="content-security-policy" content="default-src 'none'; img-src data:; media-src data:; font-src data:; style-src 'unsafe-inline' data:; frame-src 'self' data:; base-uri 'none'; form-action 'none'">`

export const page = (body: string, head = POLICY) => htmlDocument(body, head)
export const framed = (body: string, head = POLICY, outerHead = POLICY) =>
  page(frame(page(body, head)), outerHead)

export const SECRETS = [PLANTED_SECRET]

export const REFRESH = '<meta http-equiv="refresh" content="0;url=http://inner.invalid/">'

export const saved = (name: string) => fileURLToPath(new URL(`../files/${name}`, import.meta.url))

/** For one test file: writes and checks pages in a folder that is removed after its tests. */
export function scratchPages() {
  let folder = ''
  before(async () => {
    folder = await mkdtemp(join(tmpdir(), 'packmein-offline-test-'))
  })
  after(() => rm(folder, { recursive: true, force: true }))
  let written = 0
  const write = async (html: string): Promise<string> => {
    written += 1
    const path = join(folder, `${written}.html`)
    await writeFile(path, html)
    return path
  }
  const check = async (html: string, options?: CheckOptions): Promise<Finding[]> =>
    checkOffline(await write(html), options)
  return { folder: () => folder, write, check }
}

export const isBrowserFinding = ({ where }: Finding): boolean =>
  (BROWSER_SIGNALS as readonly string[]).includes(where)

export function assertFound(found: Finding[], where: BrowserSignal, detail: string): void {
  assert.ok(
    found.some((finding) => finding.where === where && finding.detail.includes(detail)),
    `no finding at "${where}" about "${detail}" in ${JSON.stringify(found)}`,
  )
}

export interface RunningProcess {
  pid: number
  parent: number
  group: number
  command: string
}

export function runningProcesses(): RunningProcess[] {
  const listing = execFileSync('ps', ['-A', '-ww', '-o', 'pid=,ppid=,pgid=,command='], {
    encoding: 'utf8',
    maxBuffer: 2 ** 26,
  })
  return listing.split('\n').map((line) => {
    const [, pid, parent, group, command = ''] = /^ *(\d+) +(\d+) +(\d+) (.*)$/.exec(line) ?? []
    return { pid: Number(pid), parent: Number(parent), group: Number(group), command }
  })
}

/** The running processes that name `folder`; a browser's main process names its profile. */
export const processesNaming = (folder: string) =>
  runningProcesses().filter(({ command }) => command.includes(folder))

/** Runs `use` with a new folder for temporary files, then expects it empty and no process on it. */
export async function leavesNothingBehind(use: (tempRoot: string) => Promise<void>): Promise<void> {
  // Chrome puts a socket under this folder, and Linux limits the length of a socket's path.
  const folder = await mkdtemp(join(tmpdir(), 'pm-'))
  try {
    await use(folder)
    assert.deepEqual(await readdir(folder), [])
    assert.deepEqual(processesNaming(folder), [])
  } finally {
    await rm(folder, { recursive: true, force: true })
  }
}

export interface ForbiddenListeners {
  /** Elements and a script that try to reach the listeners, and two remote hosts. */
  markup: string
  /** Where the browser's TCP attempts go. */
  destinations: string[]
}

/**
 * Runs `use` with a TCP and a UDP listener on loopback, then expects that nothing reached them,
 * except the kinds in `allowed`.
 */
export async function withForbiddenListeners(
  use: (listeners: ForbiddenListeners) => Promise<void>,
  allowed: readonly ('TCP' | 'UDP')[] = [],
): Promise<void> {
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
    const markup = `<img src="http://127.0.0.1:${port}/a"><img src="http://localhost:${port}/b">
<script>
fetch('http://fetch.invalid/').catch(() => {})
new WebSocket('ws://socket.invalid/')
new WebTransport('https://127.0.0.1:${udpPort}/').ready.catch(() => {})
const peer = new RTCPeerConnection({ iceServers: [{ urls: 'stun:127.0.0.1:${udpPort}' }] })
peer.createDataChannel('d')
peer.createOffer().then((offer) => peer.setLocalDescription(offer))
</script>`
    const destinations = [
      `127.0.0.1:${port}`,
      `localhost:${port}`,
      'fetch.invalid',
      'socket.invalid',
    ]
    await use({ markup, destinations })
    assert.deepEqual(
      reached.filter((kind) => !allowed.includes(kind as 'TCP' | 'UDP')),
      [],
    )
  } finally {
    web.close()
    datagrams.close()
  }
}

/** Runs `use` with a server whose one fixture holds a page with this body and head. */
export async function serving(
  {
    body,
    head = '',
    files = {},
  }: { body: string; head?: string | undefined; files?: Record<string, string> },
  use: (server: FixtureServer, url: string) => Promise<void>,
) {
  const root = await mkdtemp(join(tmpdir(), 'packmein-open-live-test-'))
  try {
    await mkdir(join(root, 'scratch'))
    await writeFile(join(root, 'scratch', 'page.html'), htmlDocument(body, head))
    for (const [name, text] of Object.entries(files))
      await writeFile(join(root, 'scratch', name), text)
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

/** Runs `use` with the origin of a server that never answers, or never ends what it answers. */
export async function stalling(use: (origin: string) => Promise<void>) {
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
export async function assertStillLoading(opening: Promise<unknown>, addresses: RegExp[]) {
  await assert.rejects(opening, (error: Error) => {
    assert.match(error.message, /was still loading/)
    for (const address of addresses) assert.match(error.message, address)
    return true
  })
}

/** The sizes, in pixels, that the "frames" fixture gives its frames. */
const FRAMES_MIDDLE_SIZE = { width: 400, height: 220 }
const FRAMES_INNER_SIZE = { width: 320, height: 100 }

/**
 * The saved file of the "frames" fixture: its three texts, each inside the frame the fixture nests
 * it in. A part left out takes with it every frame inside it.
 */
export function savedFramesPage({ middle = true, inner = true } = {}): string {
  // The frames carry titles and the page a language, which the lint of the fixture files asks for,
  // and the sizes that the fixture gives its frames, which its boxes depend on.
  const titled = (document: string, { width, height }: { width: number; height: number }) =>
    frame(document).replace(
      '<iframe ',
      `<iframe title="Frame" width="${width}" height="${height}" `,
    )
  const innerFrame = titled(page('<p>Inner frame back on the first origin.</p>'), FRAMES_INNER_SIZE)
  const middleFrame = titled(
    page(`<p>Middle frame on the second origin.</p>${inner ? innerFrame : ''}`),
    FRAMES_MIDDLE_SIZE,
  )
  return page(`<p>Outer page on the first origin.</p>${middle ? middleFrame : ''}`).replace(
    '<html>',
    '<html lang="en">',
  )
}
