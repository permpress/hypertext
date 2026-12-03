// Gate 4 (Chromium only): raw DevTools protocol in three modes: the page target
// alone, auto-attach to frame targets, and sandboxed-frame isolation turned off.
import { spawn } from 'node:child_process'
import { readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { chromium } from 'playwright'
import { sleep, tempProfile, writePage } from './lib/browsers.mjs'
import { CASES, hostFor, urlFor } from './lib/cases.mjs'
import { good } from './lib/good.mjs'
import { sinkhole } from './lib/sinkhole.mjs'

async function browser(proxyPort, extra) {
  const dir = tempProfile()
  const proc = spawn(chromium.executablePath(), ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${dir}`,
    '--no-first-run', '--no-default-browser-check', '--use-mock-keychain', '--password-store=basic',
    '--disable-background-networking', '--disable-component-update', `--proxy-server=socks5://127.0.0.1:${proxyPort}`, ...extra, 'about:blank'], { stdio: 'ignore' })
  let port
  for (let i = 0; i < 100 && !port; i++) { await sleep(100); port = await readFile(path.join(dir, 'DevToolsActivePort'), 'utf8').catch(() => null) }
  const [p, route] = port.split('\n')
  const ws = new WebSocket(`ws://127.0.0.1:${p}${route}`)
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no })
  let id = 0
  const waiting = new Map()
  const api = {
    on: () => {},
    send: (method, params = {}, sessionId) => new Promise((ok, no) => { waiting.set(++id, { ok, no, method }); ws.send(JSON.stringify({ id, method, params, sessionId })) }),
    async close() {
      const gone = new Promise((r) => proc.once('exit', r))
      api.send('Browser.close').catch(() => {})
      const hard = setTimeout(() => proc.kill('SIGKILL'), 1500)
      await gone
      clearTimeout(hard)
      await rm(dir, { recursive: true, force: true, maxRetries: 5 })
    },
  }
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data)
    if (!d.id) return api.on(d)
    const w = waiting.get(d.id); waiting.delete(d.id)
    if (d.error) w?.no(new Error(`${w.method}: ${d.error.message}`)); else w?.ok(d.result)
  }
  return api
}

async function watch(url, host, mode) {
  const allFrames = mode === 'all-frames'
  const sink = await sinkhole()
  const b = await browser(sink.port, mode === 'isolation-off' ? ['--disable-features=IsolateSandboxedIframes'] : [])
  const seen = { frameTargets: 0, pausedFrameTargets: 0, requests: [], blocked: [], cspIssues: [], log: [], allRequestUrls: [] }
  const ids = new Set()
  const enable = async (s) => {
    const calls = [b.send('Network.enable', {}, s), b.send('Audits.enable', {}, s), b.send('Log.enable', {}, s)]
    if (allFrames) calls.push(b.send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true }, s))
    await Promise.all(calls)
  }
  b.on = ({ method, params, sessionId }) => {
    if (method === 'Target.attachedToTarget' && params.targetInfo.type !== 'page') {
      seen.frameTargets++
      if (params.waitingForDebugger) seen.pausedFrameTargets++
      enable(params.sessionId).catch((e) => seen.log.push(e.message)).finally(() => b.send('Runtime.runIfWaitingForDebugger', {}, params.sessionId).catch(() => {}))
    }
    if (method === 'Network.requestWillBeSent') {
      if (!/^(data|file|about):/.test(params.request.url)) seen.allRequestUrls.push(params.request.url)
      if (params.request.url.includes(host)) { ids.add(params.requestId); seen.requests.push(sessionId === top ? 'page' : 'frame') }
    }
    if (method === 'Network.loadingFailed' && ids.has(params.requestId)) seen.blocked.push(params.blockedReason ?? params.errorText)
    const issue = method === 'Audits.issueAdded' && params.issue.details.contentSecurityPolicyIssueDetails
    if (issue && issue.blockedURL?.includes(host)) seen.cspIssues.push(issue.violatedDirective)
    if (method === 'Log.entryAdded' && (params.entry.text + params.entry.url).includes(host)) seen.log.push(params.entry.source)
  }
  const { targetId } = await b.send('Target.createTarget', { url: 'about:blank' })
  const { sessionId: top } = await b.send('Target.attachToTarget', { targetId, flatten: true })
  await enable(top)
  await b.send('Page.navigate', { url }, top)
  await sleep(1800)
  seen.sinkhole = sink.log.filter((e) => String(e.host).includes(host)).map((e) => (e.request ? 'http' : 'tcp'))
  seen.stray = [...new Set(sink.log.filter((e) => !String(e.host).includes('.sinkhole.test')).map((e) => e.host))]
  await b.close()
  sink.close()
  return seen
}

const picked = CASES.filter((c) => c.id.startsWith('frame-') || ['img', 'preconnect', 'dns-prefetch', 'before-policy'].includes(c.id))
const rows = []
for (const c of picked) for (const [variant, opts] of Object.entries(c.variants)) {
  const host = hostFor(c.id, variant, 'cdp')
  const url = writePage(`${c.id}.${variant}.cdp`, c.make(urlFor(host), opts))
  for (const mode of ['page-only', 'all-frames', 'isolation-off']) {
    const { allRequestUrls, ...s } = await watch(url, host, mode)
    rows.push({ id: c.id, variant, mode, ...s })
  }
}
const clean = await watch(writePage('good', good()), 'sinkhole.test', 'all-frames')
await writeFile('out/cdp.json', JSON.stringify({ rows, good: clean }, null, 1))
for (const r of rows) console.log(r.id.padEnd(20), r.variant.padEnd(12), r.mode.padEnd(13), `targets=${r.frameTargets} paused=${r.pausedFrameTargets} req=${r.requests} blocked=${r.blocked} issue=${r.cspIssues} log=${r.log} sink=${r.sinkhole}`, r.stray.length ? `stray=${r.stray}` : '')
console.log('good.html', clean)
