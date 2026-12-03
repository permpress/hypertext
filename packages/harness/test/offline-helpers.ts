// What the test files of the offline check and of live pages share. Every remote host in their pages
// ends in ".invalid", which never resolves. The browser under test can connect only to the sinkhole,
// which passes on nothing but the local origins that a test of a live page names.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createSocket } from 'node:dgram'
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { type AddressInfo, createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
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
  group: number
  command: string
}

export function runningProcesses(): RunningProcess[] {
  const listing = execFileSync('ps', ['-A', '-ww', '-o', 'pid=,pgid=,command='], {
    encoding: 'utf8',
    maxBuffer: 2 ** 26,
  })
  return listing.split('\n').map((line) => {
    const [, pid, group, command = ''] = /^ *(\d+) +(\d+) (.*)$/.exec(line) ?? []
    return { pid: Number(pid), group: Number(group), command }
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

/** Runs `use` with a TCP and a UDP listener on loopback, then expects that nothing reached them. */
export async function withForbiddenListeners(
  use: (listeners: ForbiddenListeners) => Promise<void>,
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
    assert.deepEqual(reached, [])
  } finally {
    web.close()
    datagrams.close()
  }
}
