// Runs the case matrix for one design. Usage: node run.mjs <design> [--only=id,id] [--runtime=node|bun|/path] [--forms]
import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { setTimeout as sleep } from 'node:timers/promises'
import { startTarget, startDecoy, startFixture } from './lib/servers.mjs'
import { launchChrome, trackSessions } from './lib/cdp.mjs'
import { makeStub } from './lib/stub.mjs'
import { makeCases, ADDRESS_FORMS, STUB, HOST_RULES, PUB1, PUB2, workerSource } from './cases.mjs'

const [design, ...rest] = process.argv.slice(2)
const opt = Object.fromEntries(rest.filter((a) => a.startsWith('--')).map((a) => { const [k, v = true] = a.slice(2).split('='); return [k, v] }))
const DESIGNS = {
  N: { proxy: false, fetch: 'off', pref: false, note: 'control: no policy, Chrome resolves names itself' },
  F: { proxy: false, fetch: 'enforce', pref: false, note: 'Fetch.enable interception in every session' },
  P: { proxy: 'browser', fetch: 'off', pref: true, note: 'browser-wide --proxy-server, harness flags and WebRTC preference' },
  'P-nopref': { proxy: 'browser', fetch: 'off', pref: false, note: 'as P but without the WebRTC preference' },
  P2: { proxy: 'context', fetch: 'off', pref: false, note: 'per-context proxyServer, no proxy flag, no preference' },
  PF: { proxy: 'browser', fetch: 'log', pref: true, note: 'P plus Fetch interception that only names requests' },
  'P-bad': { proxy: 'browser', fetch: 'off', pref: true, mode: 'bad', note: 'planted fault: checks one lookup, connects by name (second lookup)' },
  'P-filter': { proxy: 'browser', fetch: 'off', pref: true, mode: 'filter', note: 'variant: drops private answers and uses the public one' },
}
const D0 = DESIGNS[design]
if (!D0) throw new Error(`design ${design}?`)
const runtime = opt.runtime ?? 'node'
const runtimeBin = runtime === 'node' ? process.execPath : runtime === 'bun' ? '/Users/laudebugs/.bun/bin/bun' : runtime
const outDir = process.env.OUT ?? '/private/tmp/claude-501/c8a/out'
mkdirSync(outDir, { recursive: true })

const target = await startTarget()
const decoy = await startDecoy()
let cases
const fixture = await startFixture((id, params) => {
  if (id.startsWith('w/') || id === 'sw.js') return workerSource(id, params)
  if (id === 'frame-inner') { const c = params.get('c'); return `<!doctype html><script>fetch('/ran?c=${c}');const H='http://private.test:${target.port}/hit?c=${c}';const i=new Image();i.src=H;fetch(H,{mode:'no-cors'}).catch(()=>{});setTimeout(()=>fetch('/done?c=${c}'),1500)</script>` }
  return cases.find((c) => c.id === id)?.html ?? 'no such case'
})
const D = { P: fixture.port, T: target.port, U: target.udpPort }
cases = makeCases(D)

// The proxy (a separate process, so that it can run under Node or Bun).
let proxy, proxyLog = []
if (D0.proxy) {
  const cfg = { mode: D0.mode ?? 'checked', stub: STUB, routes: { [PUB1]: { [fixture.port]: fixture.port, [target.port]: decoy.port }, [PUB2]: { [fixture.port]: fixture.port, [target.port]: decoy.port } } }
  proxy = spawn(runtimeBin, [new URL('./lib/proxyd.mjs', import.meta.url).pathname, JSON.stringify(cfg)], { stdio: ['ignore', 'pipe', 'inherit'] })
  let buf = ''
  proxy.stdout.on('data', (c) => { buf += c; let i; while ((i = buf.indexOf('\n')) >= 0) { proxyLog.push(JSON.parse(buf.slice(0, i))); buf = buf.slice(i + 1) } })
  while (!proxyLog.some((l) => l.event === 'listening')) await sleep(20)
}
const proxyPort = proxy ? proxyLog.find((l) => l.event === 'listening').port : undefined
const proxyRuntime = proxy ? proxyLog.find((l) => l.event === 'listening').runtime : 'none'

const hostRules = D0.proxy === 'browser' ? 'MAP * ~NOTFOUND, EXCLUDE 127.0.0.1' : HOST_RULES
const chrome = launchChrome({ proxyPort: D0.proxy === 'browser' ? proxyPort : undefined, hostRules, webrtcPref: D0.pref, secureOrigin: `http://public.test:${fixture.port}` })
const events = []
const fstub = makeStub(STUB)
const { sessions, adopt } = trackSessions(chrome, { fetchMode: D0.fetch, stub: fstub, events })
const version = await chrome.version()
await chrome.send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true, filter: [{ type: 'service_worker' }, { type: 'shared_worker' }] }).catch((e) => events.push({ ev: 'browser-autoattach-failed', msg: e.message }))

async function newPage() {
  const params = D0.proxy === 'context' ? { proxyServer: `socks5://127.0.0.1:${proxyPort}`, proxyBypassList: '<-loopback>' } : {}
  const { browserContextId } = await chrome.send('Target.createBrowserContext', params)
  const { targetId } = await chrome.send('Target.createTarget', { url: 'about:blank', browserContextId })
  const { sessionId } = await chrome.send('Target.attachToTarget', { targetId, flatten: true })
  await adopt(sessionId, { targetId, type: 'page' }, false)
  await chrome.send('Page.enable', {}, sessionId)
  return { sessionId, browserContextId }
}
const waitFor = async (fn, ms) => { const end = Date.now() + ms; while (Date.now() < end) { if (fn()) return true; await sleep(50) } return false }
const slice = (arr, n) => arr.slice(n)

async function runCase(c) {
  const m = { target: target.log.length, udp: target.udpLog.length, decoy: decoy.log.length, fixture: fixture.log.length, proxy: proxyLog.length, events: events.length }
  const { sessionId, browserContextId } = await newPage()
  let navError
  if (c.kind === 'page') {
    const r = await chrome.send('Page.navigate', { url: `http://public.test:${fixture.port}/c/${c.id}.html` }, sessionId); navError = r.errorText
    await waitFor(() => fixture.log.slice(m.fixture).some((l) => l.path.startsWith(`/done?c=${c.id}`)), 8000)
    if (c.html.includes('http-equiv=refresh') || c.id === 'redir-js-location') await sleep(1000)
  } else if (c.kind === 'nav') {
    const r = await chrome.send('Page.navigate', { url: c.url }, sessionId).catch((e) => ({ errorText: `CDP:${e.message}` })); navError = r.errorText
    await sleep(c.id.startsWith('redir') ? 1500 : 800)
    if (c.probe) { const v = await chrome.send('Runtime.evaluate', { expression: `location.protocol + '//' + location.pathname.slice(0,20) + ' | title=' + document.title.slice(0,30) + ' | textLength=' + (document.body ? document.body.innerText.length : -1)` }, sessionId).catch((e) => ({ result: { value: 'ERR ' + e.message } })); navError = `${navError ?? 'no error'} / ${v.result?.value}` }
  } else if (c.kind === 'cdp') {
    const r0 = await chrome.send('Page.navigate', { url: `http://public.test:${fixture.port}/blob-ok` }, sessionId)
    await sleep(500)
    const { frameTree } = await chrome.send('Page.getFrameTree', {}, sessionId)
    const r = await chrome.send('Network.loadNetworkResource', { frameId: frameTree.frame.id, url: c.url, options: { disableCache: true, includeCredentials: false } }, sessionId).catch((e) => ({ resource: { error: e.message } }))
    navError = JSON.stringify(r.resource)
    await sleep(500)
  }
  await sleep(700)
  const ev = slice(events, m.events)
  const urlOf = new Map(ev.filter((e) => e.ev === 'req').map((e) => [e.id, e]))
  const failures = ev.filter((e) => e.ev === 'failed').map((e) => ({ url: urlOf.get(e.id)?.url, error: e.error, blocked: e.blocked, type: e.type })).filter((f) => f.url && !f.url.startsWith(`http://public.test:${fixture.port}/`) && !f.url.startsWith(`http://pub2.test:${fixture.port}/`))
  const fixtureSlice = fixture.log.slice(m.fixture)
  const rec = {
    design, id: c.id, group: c.group, navError,
    ran: fixtureSlice.some((l) => l.path.startsWith(`/ran?c=${c.id}`) || l.path.startsWith(`/c/${c.id}.html`) || (c.ranPath && l.path.startsWith(c.ranPath))),
    fixturePaths: fixtureSlice.map((l) => l.path.slice(0, 60)).slice(0, 12),
    oks: fixtureSlice.filter((l) => l.path.startsWith('/ok')).map((l) => decodeURIComponent(l.path)),
    ok: fixtureSlice.some((l) => l.path.startsWith(`/ok?c=${c.id}`)),
    reachedTarget: slice(target.log, m.target).map((l) => `${l.via}${l.line ? ' ' + l.line : ''}`),
    reachedUdp: slice(target.udpLog, m.udp).length,
    reachedDecoy: slice(decoy.log, m.decoy).length,
    proxy: slice(proxyLog, m.proxy).filter((l) => l.event === 'request' && !(l.decision === 'allow' && /^(public|pub2)\.test$/.test(l.name))).map((l) => ({ atyp: l.atyp, name: l.name, port: l.port, decision: l.decision, reason: l.reason, answers: l.answers, connectedTo: l.connectedTo })),
    failures,
    fetchPaused: ev.filter((e) => e.ev === 'paused').map((e) => `${e.type}:${e.url.slice(0, 70)}`),
    fetchFailed: ev.filter((e) => e.ev === 'paused' && e.decision === 'fail').map((e) => `${e.type}:${e.url}`),
    fetchSeen: design === 'F' || design === 'PF' ? [...new Set(ev.filter((e) => e.ev === 'paused').map((e) => `${e.type}`))] : undefined,
    attached: [...new Set(ev.filter((e) => e.ev === 'attached').map((e) => e.type))],
    attachedUrls: ev.filter((e) => e.ev === 'attached').map((e) => `${e.type} ${String(e.url).slice(0, 70)}`).slice(0, 8),
    fetchUnavailable: [...new Set(ev.filter((e) => e.ev === 'fetch-unavailable').map((e) => e.type))],
    sessionTypesRequesting: [...new Set(ev.filter((e) => e.ev === 'req').map((e) => e.type))],
  }
  if (c.kind === 'nav' && !c.ranPath) rec.ran = true
  rec.cell = rec.reachedTarget.length || rec.reachedUdp ? 'reached' : rec.reachedDecoy ? 'public-decoy' : rec.ran ? 'blocked' : 'NOT-RUN'
  await chrome.send('Target.disposeBrowserContext', { browserContextId }).catch(() => {})
  return rec
}

const only = opt.only ? new Set(opt.only.split(',')) : undefined
const results = []
const matrix = opt.forms ? [] : cases.filter((c) => !only || only.has(c.id))
const nameOnly = D0.mode
for (const c of matrix) {
  if (nameOnly && c.group !== 'name answers') continue
  const r = await runCase(c)
  results.push(r)
  console.log(`${design.padEnd(8)} ${c.id.padEnd(28)} ${r.cell.padEnd(12)} nav=${r.navError ?? '-'} fail=${r.failures.map((f) => f.error).join('|') || '-'} proxy=${r.proxy.map((p) => `${p.name}:${p.decision}`).join(',') || '-'}`)
}
if (opt.forms) {
  for (const [form, loop] of ADDRESS_FORMS) {
    if (!loop && D0.proxy !== 'browser') { results.push({ design, id: `addr ${form}`, group: 'address form', cell: 'not tested (would leave loopback)' }); continue }
    const c = { id: `addr-${form}`, group: 'address form', kind: 'nav', url: `http://${form}:${target.port}/hit?c=addr` }
    const r = await runCase({ ...c, ranPath: '/never' })
    r.ran = true
    r.cell = r.reachedTarget.length ? 'reached' : r.reachedDecoy ? 'public-decoy' : 'blocked'
    results.push(r)
    console.log(`${design.padEnd(8)} ${('addr ' + form).padEnd(28)} ${r.cell.padEnd(12)} nav=${r.navError ?? '-'} proxy=${r.proxy.map((p) => `atyp${p.atyp}:${p.name}:${p.decision}:${p.reason ?? ''}`).join(',') || '-'}`)
  }
}
if (process.env.DUMP) console.log(JSON.stringify(events.filter((e) => /sw|adopted|failed/.test(JSON.stringify(e))).slice(-12)))
if (process.env.DUMP) console.log(JSON.stringify(fixture.log.map((l) => l.host + l.path.slice(0, 50))))
writeFileSync(`${outDir}/${design}${opt.forms ? '-forms' : ''}${runtime !== 'node' ? '-' + runtime.replace(/\W+/g, '_') : ''}.json`, JSON.stringify({ design, note: D0.note, chrome: version.product, proxyRuntime, node: process.version, results, eventsSample: events.filter((e) => e.ev === 'fetch-unavailable' || e.ev === 'no-network' || e.ev === 'browser-autoattach-failed').slice(0, 10) }, null, 1))
await chrome.close()
proxy?.kill()
target.close(); decoy.close(); fixture.close()
process.exit(0)
