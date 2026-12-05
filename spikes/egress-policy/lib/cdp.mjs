// Launches Chrome over pipes and speaks CDP. Spike code, shaped after packages/harness/src/chrome.ts.
import { spawn, execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { isPublicAddress } from './classify.mjs'

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const OWN = ['AimEnabled', 'AutofillServerCommunication', 'NetworkTimeServiceQuerying', 'OptimizationHints', 'PreconnectToSearch']

export function launchChrome({ proxyUrl, proxyPort, hostRules, extraFlags = [], webrtcPref = true, secureOrigin }) {
  const profile = mkdtempSync(join(tmpdir(), 'c8a-chrome-'))
  mkdirSync(join(profile, 'Default'))
  const prefs = { browser: { enable_spellchecking: false }, safebrowsing: { enabled: false }, spellcheck: { dictionaries: [] } }
  if (webrtcPref) prefs.webrtc = { ip_handling_policy: 'disable_non_proxied_udp' }
  writeFileSync(join(profile, 'Default', 'Preferences'), JSON.stringify(prefs))
  const args = [
    '--headless=new', '--remote-debugging-pipe', `--user-data-dir=${profile}`, '--no-first-run',
    '--no-default-browser-check', '--use-mock-keychain', '--password-store=basic', '--disable-breakpad',
    '--disable-crash-reporter', '--disable-extensions', '--disable-quic',
    `--disable-features=IsolateSandboxedIframes,${OWN.join(',')}`,
    '--disable-background-networking', '--disable-component-update', '--gaia-url=http://127.0.0.1:9',
    `--host-resolver-rules=${hostRules}`,
    `--unsafely-treat-insecure-origin-as-secure=${secureOrigin}`,
  ]
  if (proxyUrl || proxyPort) args.push(`--proxy-server=${proxyUrl ?? `socks5://127.0.0.1:${proxyPort}`}`, '--proxy-bypass-list=<-loopback>')
  args.push(...extraFlags, 'about:blank')
  const child = spawn(CHROME, args, { detached: true, stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'], env: { PATH: '/usr/bin:/bin', HOME: profile, TMPDIR: profile, LANG: 'en_US.UTF-8' } })
  let stderr = ''
  child.stderr.on('data', (c) => { stderr = (stderr + c).slice(-3000) })
  const waiting = new Map()
  const listeners = []
  let id = 0
  let rest = ''
  child.stdio[4].setEncoding('utf8').on('data', (chunk) => {
    rest += chunk
    let i
    while ((i = rest.indexOf('\0')) >= 0) {
      const m = JSON.parse(rest.slice(0, i)); rest = rest.slice(i + 1)
      if (m.id !== undefined) { const w = waiting.get(m.id); waiting.delete(m.id); if (w) m.error ? w.reject(Object.assign(new Error(m.error.message), { code: m.error.code })) : w.resolve(m.result) }
      else for (const l of listeners) l(m)
    }
  })
  const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    const n = ++id; waiting.set(n, { resolve, reject })
    child.stdio[3].write(`${JSON.stringify({ id: n, method, params, sessionId })}\0`)
  })
  const rss = () => {
    const rows = execFileSync('ps', ['-axo', 'pid=,ppid=,rss=']).toString().trim().split('\n').map((l) => l.trim().split(/\s+/).map(Number))
    const kids = new Map(); for (const [p, pp, r] of rows) { if (!kids.has(pp)) kids.set(pp, []); kids.get(pp).push([p, r]) }
    let total = 0; const stack = [[child.pid, rows.find((r) => r[0] === child.pid)?.[2] ?? 0]]
    while (stack.length) { const [p, r] = stack.pop(); total += r; for (const k of kids.get(p) ?? []) stack.push(k) }
    return total
  }
  const close = async () => {
    try { process.kill(-child.pid, 'SIGKILL') } catch {}
    await new Promise((r) => setTimeout(r, 300)); rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  }
  return { send, listen: (l) => listeners.push(l), close, rss, pid: child.pid, stderr: () => stderr, version: () => send('Browser.getVersion') }
}

/**
 * Tracks every session: turns on Network logging in each, optionally Fetch interception (enforce
 * or log), and attaches recursively to frames and workers. `events` collects what each session saw.
 */
export function trackSessions(chrome, { fetchMode = 'off', stub, events }) {
  const sessions = new Map()
  async function adopt(sessionId, targetInfo, waitingForDebugger) {
      sessions.set(sessionId, targetInfo)
      events.push({ ev: 'attached', type: targetInfo.type, url: targetInfo.url, sid: sessionId })
      const t = targetInfo.type
      // A worker that is waiting for a debugger answers only after every attached session has resumed
      // it, so for workers the commands are sent in order and not awaited, and the resume comes last.
      const isWorker = t.includes('worker')
      const wait = (p) => (isWorker ? undefined : p)
      await wait(chrome.send('Network.enable', {}, sessionId).catch((e) => events.push({ ev: 'no-network', type: t, msg: e.message })))
      if (fetchMode !== 'off') await wait(chrome.send('Fetch.enable', { patterns: [{ urlPattern: '*' }] }, sessionId).then(() => events.push({ ev: 'fetch-on', type: t })).catch((e) => events.push({ ev: 'fetch-unavailable', type: t, msg: e.message })))
      await wait(chrome.send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true }, sessionId).catch(() => {}))
      events.push({ ev: 'adopted', type: t, url: targetInfo.url?.slice(0, 80), waiting: waitingForDebugger })
      if (waitingForDebugger) await wait(chrome.send('Runtime.runIfWaitingForDebugger', {}, sessionId).catch(() => {}))
  }
  chrome.listen(async (m) => {
    const sid = m.sessionId ?? 'browser'
    if (m.method === 'Target.attachedToTarget') {
      if (!sessions.has(m.params.sessionId)) await adopt(m.params.sessionId, m.params.targetInfo, m.params.waitingForDebugger)
    } else if (m.method === 'Network.requestWillBeSent') {
      events.push({ ev: 'req', type: sessions.get(sid)?.type, url: m.params.request.url, id: m.params.requestId, initiator: m.params.initiator?.type })
    } else if (m.method === 'Network.loadingFailed') {
      events.push({ ev: 'failed', type: sessions.get(sid)?.type, id: m.params.requestId, error: m.params.errorText, blocked: m.params.blockedReason })
    } else if (m.method === 'Network.responseReceived') {
      events.push({ ev: 'resp', id: m.params.requestId, status: m.params.response.status, url: m.params.response.url })
    } else if (m.method === 'Fetch.requestPaused') {
      const { requestId, request } = m.params
      let decision = 'continue'; let why = ''
      let u; try { u = new URL(request.url) } catch {}
      if (u && (u.protocol === 'http:' || u.protocol === 'https:' || u.protocol === 'ws:' || u.protocol === 'wss:')) {
        const host = u.hostname.replace(/^\[|\]$/g, '')
        const literal = /^[\d.]+$|:/.test(host)
        const answers = literal ? [host] : stub.lookup(host)
        if (fetchMode === 'enforce' && (answers.length === 0 || answers.some((a) => !isPublicAddress(a)))) { decision = 'fail'; why = `answers ${answers.join(',') || 'none'}` }
      }
      events.push({ ev: 'paused', type: sessions.get(sid)?.type, url: request.url, decision, why, redirect: m.params.redirectedRequestId ? true : undefined })
      if (decision === 'fail') await chrome.send('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' }, sid).catch(() => {})
      else await chrome.send('Fetch.continueRequest', { requestId }, sid).catch(() => {})
    }
  })
  return { sessions, adopt }
}
