// Authenticated proxies: does Chrome 158 send SOCKS5 credentials, and is an HTTP proxy with auth workable?
import { spawn } from 'node:child_process'
import { createServer, connect } from 'node:net'
import { request } from 'node:http'
import { setTimeout as sleep } from 'node:timers/promises'
import { startTarget, startDecoy, startFixture } from './lib/servers.mjs'
import { launchChrome, trackSessions } from './lib/cdp.mjs'
import { makeStub } from './lib/stub.mjs'
import { isPublicAddress } from './lib/classify.mjs'
import { STUB, PUB1, PUB2, workerSource } from './cases.mjs'

const target = await startTarget(); const decoy = await startDecoy()
const fixture = await startFixture((id, params) => {
  if (id.startsWith('w/')) return workerSource(id, params)
  return `<!doctype html><script>fetch('/ran?c=${id}');const H='http://private.test:${target.port}/hit?c=${id}';new Image().src=H;new Worker('/w/fetch.js?h='+encodeURIComponent(H));fetch('http://pub2.test:${fixture0.port}/ok?c=${id}-pub2',{mode:'no-cors'});setTimeout(()=>fetch('/done?c=${id}'),1500)</script>`
})
const fixture0 = fixture
const results = {}
const AUTH = { user: 'packmein', pass: 'secret' }
const hdr = 'Basic ' + Buffer.from(`${AUTH.user}:${AUTH.pass}`).toString('base64')

// A tiny HTTP proxy with Basic auth: CONNECT and absolute-form GET, resolve once, connect to the checked address.
const stub = makeStub(STUB); const hlog = []
const routes = { [PUB1]: { [fixture.port]: fixture.port, [target.port]: decoy.port }, [PUB2]: { [fixture.port]: fixture.port } }
function check(name, port) {
  const answers = stub.lookup(name)
  if (!answers.length || answers.some((a) => !isPublicAddress(a))) return { refuse: true, answers }
  const local = routes[answers[0]]?.[String(port)]
  return local ? { local, answers } : { refuse: true, answers }
}
const hp = createServer((sock) => {
  sock.on('error', () => {})
  sock.once('data', (d) => {
    const head = d.toString('latin1'); const [line] = head.split('\r\n'); const [method, url] = line.split(' ')
    const authed = head.toLowerCase().includes(`proxy-authorization: ${hdr.toLowerCase()}`)
    if (!authed) { hlog.push({ line, decision: '407' }); return sock.end('HTTP/1.1 407 Proxy Authentication Required\r\nProxy-Authenticate: Basic realm="p"\r\nConnection: close\r\nContent-Length: 0\r\n\r\n') }
    if (method === 'CONNECT') {
      const [name, port] = url.split(':'); const c = check(name, Number(port))
      hlog.push({ line, decision: c.refuse ? 'refuse' : 'allow' })
      if (c.refuse) return sock.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n')
      const up = connect(c.local, '127.0.0.1', () => { sock.write('HTTP/1.1 200 Connection Established\r\n\r\n'); sock.pipe(up); up.pipe(sock) }); up.on('error', () => sock.destroy())
    } else {
      const u = new URL(url); const c = check(u.hostname, Number(u.port || 80))
      hlog.push({ line, decision: c.refuse ? 'refuse' : 'allow' })
      if (c.refuse) return sock.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n')
      const up = request({ host: '127.0.0.1', port: c.local, method, path: u.pathname + u.search, headers: { host: u.host } }, (r) => { sock.write(`HTTP/1.1 ${r.statusCode} X\r\n${Object.entries(r.headers).filter(([k]) => k !== 'transfer-encoding' && k !== 'connection').map(([k, v]) => `${k}: ${v}`).join('\r\n')}\r\nConnection: close\r\n\r\n`); r.pipe(sock) })
      up.on('error', () => sock.destroy()); up.end()
    }
  })
})
await new Promise((r) => hp.listen(0, '127.0.0.1', r)); const hport = hp.address().port

async function trial(name, chromeOpts, { handleAuth = false } = {}) {
  const events = []
  const chrome = launchChrome({ hostRules: 'MAP * ~NOTFOUND, EXCLUDE 127.0.0.1', webrtcPref: true, secureOrigin: 'http://public.test:1', ...chromeOpts })
  trackSessions(chrome, { fetchMode: 'off', stub: makeStub(STUB), events })
  const authSeen = []
  if (handleAuth) chrome.listen(async (m) => {
    if (m.method === 'Fetch.authRequired') { authSeen.push(m.params.authChallenge.source); await chrome.send('Fetch.continueWithAuth', { requestId: m.params.requestId, authChallengeResponse: { response: 'ProvideCredentials', username: AUTH.user, password: AUTH.pass } }, m.sessionId).catch(() => {}) }
    if (m.method === 'Fetch.requestPaused') chrome.send('Fetch.continueRequest', { requestId: m.params.requestId }, m.sessionId).catch(() => {})
  })
  const { targetId } = await chrome.send('Target.createTarget', { url: 'about:blank' })
  const { sessionId } = await chrome.send('Target.attachToTarget', { targetId, flatten: true })
  await chrome.send('Network.enable', {}, sessionId); await chrome.send('Page.enable', {}, sessionId)
  if (handleAuth) await chrome.send('Fetch.enable', { handleAuthRequests: true, patterns: [{ urlPattern: '*' }] }, sessionId)
  const m0 = { f: fixture.log.length, t: target.log.length, d: decoy.log.length, h: hlog.length }
  const r = await chrome.send('Page.navigate', { url: `http://public.test:${fixture.port}/c/${name}.html` }, sessionId)
  await sleep(3500)
  const dom = await chrome.send('Runtime.evaluate', { expression: 'location.href + " | " + document.documentElement.outerHTML.slice(0,200)' }, sessionId).catch((e) => ({ result: { value: String(e.message) } }))
  events.push({ ev: 'dom', v: dom.result?.value })
  const fx = fixture.log.slice(m0.f).map((l) => l.path)
  results[name] = { navError: r.errorText, dom: events.filter((e) => e.ev === 'dom' || e.ev === 'failed').map((e) => e.v ?? e.error), pageLoaded: fx.some((p) => p.startsWith(`/ran?c=${name}`)), pub2Reached: fx.some((p) => p.startsWith(`/ok?c=${name}-pub2`)), targetHits: target.log.length - m0.t, decoyHits: decoy.log.length - m0.d, authChallengesHandled: authSeen, proxyLog: hlog.slice(m0.h).map((l) => `${l.line.split(' ').slice(0, 2).join(' ')} -> ${l.decision}`).slice(0, 12), }
  await chrome.close()
}

// A. SOCKS5 proxy that insists on user/password
const sp = spawn(process.execPath, [new URL('./lib/proxyd.mjs', import.meta.url).pathname, JSON.stringify({ stub: STUB, routes, requireAuth: AUTH })], { stdio: ['ignore', 'pipe', 'inherit'] })
const slog = []; let buf = ''; sp.stdout.on('data', (c) => { buf += c; let i; while ((i = buf.indexOf('\n')) >= 0) { slog.push(JSON.parse(buf.slice(0, i))); buf = buf.slice(i + 1) } })
while (!slog.some((l) => l.event === 'listening')) await sleep(20)
const sport = slog.find((l) => l.event === 'listening').port
await trial('socks-with-credentials-in-flag', { proxyUrl: `socks5://${AUTH.user}:${AUTH.pass}@127.0.0.1:${sport}` })
results['socks-with-credentials-in-flag'].proxyEvents = slog.filter((l) => l.event && l.event !== 'listening').map((l) => `${l.event} ${JSON.stringify(l.methods ?? l.ok ?? '')}`).slice(0, 5)
// B. HTTP proxy with Basic auth, auth answered through Fetch.authRequired in the page session only
await trial('http-proxy-auth-via-fetch', { proxyUrl: `http://127.0.0.1:${hport}` }, { handleAuth: true })
// C. Same without answering the challenge
await trial('http-proxy-auth-unanswered', { proxyUrl: `http://127.0.0.1:${hport}` })
console.log(JSON.stringify(results, null, 1))
sp.kill(); hp.close(); target.close(); decoy.close(); fixture.close(); process.exit(0)
