// Minimal DevTools Protocol client over Node's built-in WebSocket, plus Chrome launch.
import { spawn } from 'node:child_process'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const CHROME = process.env.CHROME ??
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'

export class Connection {
  #id = 0
  #pending = new Map()
  #listeners = []
  constructor(ws) {
    this.ws = ws
    ws.addEventListener('message', (e) => {
      const m = JSON.parse(e.data)
      if (m.id) {
        const p = this.#pending.get(m.id)
        if (!p) return
        this.#pending.delete(m.id)
        clearTimeout(p.timer)
        m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result)
      } else for (const l of this.#listeners) l(m.method, m.params, m.sessionId)
    })
    ws.addEventListener('close', (e) => {
      this.closed = `connection closed, code ${e.code}`
      for (const p of this.#pending.values()) p.reject(new Error(this.closed))
      this.#pending.clear()
    })
  }
  send(method, params = {}, sessionId, timeoutMs = 30000) {
    if (this.ws.readyState !== 1) return Promise.reject(new Error(this.closed ?? 'connection closed'))
    const id = ++this.#id
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#pending.delete(id)
        reject(new Error(`timeout ${method}`))
      }, timeoutMs)
      this.#pending.set(id, { resolve, reject, timer })
      this.ws.send(JSON.stringify({ id, method, params, sessionId }))
    })
  }
  on(listener) { this.#listeners.push(listener) }
}

// Always a fresh temporary profile, removed on close.
export async function launch({ prefs, args = [] } = {}) {
  const profile = await mkdtemp(join(tmpdir(), 'e3-profile-'))
  if (prefs) {
    await mkdir(join(profile, 'Default'))
    await writeFile(join(profile, 'Default', 'Preferences'), JSON.stringify(prefs))
  }
  const child = spawn(CHROME, [
    '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
    '--no-first-run', '--no-default-browser-check', '--disable-background-networking',
    '--disable-component-update', '--disable-sync', '--lang=en-US', '--use-mock-keychain',
    ...args, 'about:blank',
  ], { stdio: 'ignore' })
  // A crashed run must not leave a browser or a profile behind.
  const abandon = () => { child.kill('SIGKILL'); rmSync(profile, { recursive: true, force: true, maxRetries: 5 }) }
  process.once('exit', abandon)
  let lines
  for (let i = 0; i < 600; i++) {
    try {
      lines = (await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')
      if (lines[1]) break
    } catch {}
    await sleep(100)
  }
  if (!lines?.[1]) { abandon(); throw new Error('Chrome did not start') }
  const ws = new WebSocket(`ws://127.0.0.1:${lines[0]}${lines[1]}`)
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j })
  const cdp = new Connection(ws)
  const version = await cdp.send('Browser.getVersion')
  return {
    cdp, version,
    async close() {
      const exited = new Promise((r) => child.once('exit', r))
      cdp.send('Browser.close').catch(() => {})
      await Promise.race([exited, sleep(5000).then(() => child.kill('SIGKILL'))])
      await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
      process.off('exit', abandon)
    },
  }
}
