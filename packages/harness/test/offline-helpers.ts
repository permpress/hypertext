// What the test files of the offline check share. Every remote host in their pages ends in
// ".invalid", which never resolves, and the browser under test can connect only to the sinkhole.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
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
