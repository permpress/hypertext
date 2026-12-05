// Time and memory with and without the proxy. Usage: node cost.mjs <N|P|P2>
import { spawn } from 'node:child_process'
import { execFileSync } from 'node:child_process'
import { setTimeout as sleep } from 'node:timers/promises'
import { startFixture, startDecoy, startTarget } from './lib/servers.mjs'
import { launchChrome, trackSessions } from './lib/cdp.mjs'
import { makeStub } from './lib/stub.mjs'
import { STUB, HOST_RULES, PUB1, PUB2 } from './cases.mjs'

const design = process.argv[2]
const target = await startTarget(); const decoy = await startDecoy()
let fx
fx = await startFixture((id) => {
  const A = `http://public.test:${fx.port}`, B = `http://pub2.test:${fx.port}`
  if (id === 'frames') return `<!doctype html><p>Outer</p><iframe src="${B}/c/middle.html"></iframe>`
  if (id === 'middle') return `<!doctype html><p>Middle</p><iframe src="${A}/c/inner.html"></iframe>`
  if (id === 'inner') return '<!doctype html><p>Inner</p>'
  if (id === 'hundred') return `<!doctype html>${Array.from({ length: 100 }, (_, i) => `<img src="/blob-ok?i=${i}" width=1 height=1>`).join('')}`
  return ''
})
let proxy; const plog = []
if (design !== 'N') {
  const cfg = { stub: STUB, routes: { [PUB1]: { [fx.port]: fx.port }, [PUB2]: { [fx.port]: fx.port } } }
  proxy = spawn(process.execPath, [new URL('./lib/proxyd.mjs', import.meta.url).pathname, JSON.stringify(cfg)], { stdio: ['ignore', 'pipe', 'inherit'] })
  let buf = ''; proxy.stdout.on('data', (c) => { buf += c; let i; while ((i = buf.indexOf('\n')) >= 0) { plog.push(JSON.parse(buf.slice(0, i))); buf = buf.slice(i + 1) } })
  while (!plog.some((l) => l.event === 'listening')) await sleep(20)
}
const pport = plog[0]?.port
const chrome = launchChrome({ proxyPort: design === 'P' ? pport : undefined, hostRules: design === 'P' ? 'MAP * ~NOTFOUND, EXCLUDE 127.0.0.1' : HOST_RULES, webrtcPref: design === 'P', secureOrigin: 'http://public.test:1' })
const events = []; trackSessions(chrome, { fetchMode: 'off', stub: makeStub(STUB), events })
const proxyRss = () => proxy ? Number(execFileSync('ps', ['-o', 'rss=', '-p', String(proxy.pid)]).toString()) : 0
const out = { design, chrome: (await chrome.version()).product, rssBeforeKB: chrome.rss(), runs: {} }
for (const page of ['frames', 'hundred']) {
  const times = []; const reqs = []
  for (let rep = 0; rep < 8; rep++) {
    const params = design === 'P2' ? { proxyServer: `socks5://127.0.0.1:${pport}`, proxyBypassList: '<-loopback>' } : {}
    const { browserContextId } = await chrome.send('Target.createBrowserContext', params)
    const { targetId } = await chrome.send('Target.createTarget', { url: 'about:blank', browserContextId })
    const { sessionId } = await chrome.send('Target.attachToTarget', { targetId, flatten: true })
    await chrome.send('Page.enable', {}, sessionId); await chrome.send('Network.enable', {}, sessionId)
    let n = 0; chrome.listen((m) => { if (m.method === 'Network.requestWillBeSent' && m.sessionId === sessionId) n++ })
    const done = new Promise((r) => chrome.listen((m) => { if (m.method === 'Page.loadEventFired' && m.sessionId === sessionId) r() }))
    const t0 = performance.now()
    await chrome.send('Page.navigate', { url: `http://public.test:${fx.port}/c/${page}.html` }, sessionId)
    await done; await sleep(150)
    times.push(Math.round(performance.now() - t0 - 150)); reqs.push(n)
    if (rep === 7) out.runs[page + '-rssKB'] = { chromeTree: chrome.rss(), proxy: proxyRss() }
    await chrome.send('Target.disposeBrowserContext', { browserContextId }).catch(() => {})
  }
  out.runs[page] = { loadMs: times, firstMs: times[0], medianMs: [...times].sort((a, b) => a - b)[4], requests: reqs[7] }
}
console.log(JSON.stringify(out))
await chrome.close(); proxy?.kill(); target.close(); decoy.close(); fx.close(); process.exit(0)
