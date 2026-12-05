// Fixture, target, decoy and UDP-target servers on loopback. Spike code.
import { createServer } from 'node:http'
import { createSocket } from 'node:dgram'

function listen(server, port = 0, host = '127.0.0.1') {
  return new Promise((resolve) => server.listen(port, host, () => resolve(server.address().port)))
}

/** The target stands for a private address: it logs every connection it receives. */
export async function startTarget() {
  const log = []
  const server = createServer((req, res) => {
    log.push({ t: Date.now(), via: 'http', line: `${req.method} ${req.url}`, host: req.headers.host })
    res.setHeader('access-control-allow-origin', '*')
    res.end('target')
  })
  server.on('connection', (s) => { log.push({ t: Date.now(), via: 'tcp', from: s.remotePort }); s.on('error', () => {}) })
  server.on('upgrade', (req, socket) => { log.push({ t: Date.now(), via: 'upgrade', line: req.url }); socket.on('error', () => {}); socket.destroy() })
  const port = await listen(server, 0, '::')
  const udp = createSocket('udp4')
  const udpLog = []
  udp.on('message', (m, r) => udpLog.push({ t: Date.now(), via: 'udp', bytes: m.length, from: r.port }))
  await new Promise((r) => udp.bind(0, '127.0.0.1', r))
  return { port, udpPort: udp.address().port, log, udpLog, close: () => { server.close(); server.closeAllConnections?.(); udp.close() } }
}

/** The decoy answers where a public name's connection to the target's port is rerouted. */
export async function startDecoy() {
  const log = []
  const server = createServer((req, res) => { log.push({ t: Date.now(), line: `${req.method} ${req.url}` }); res.end('decoy') })
  server.on('connection', (s) => { log.push({ t: Date.now(), via: 'tcp' }); s.on('error', () => {}) })
  const port = await listen(server)
  return { port, log, close: () => { server.close(); server.closeAllConnections?.() } }
}

/** The fixture serves case pages for every Host on one port; `pages` maps ids to page builders. */
export async function startFixture(buildPage) {
  const log = []
  const server = createServer((req, res) => {
    const url = new URL(req.url, 'http://x')
    log.push({ t: Date.now(), host: req.headers.host, path: url.pathname + url.search })
    const send = (type, body, status = 200, headers = {}) => { res.writeHead(status, { 'content-type': type, 'access-control-allow-origin': '*', ...headers }); res.end(body) }
    const to = url.searchParams.get('to')
    if (url.pathname === '/r302') return send('text/plain', '', 302, { location: to })
    if (url.pathname === '/r307') return send('text/plain', '', 307, { location: to })
    if (url.pathname === '/refresh') return send('text/html', '<p>refresh header page</p>', 200, { refresh: `0; url=${to}` })
    if (url.pathname.startsWith('/c/')) { const html = buildPage(url.pathname.slice(3).replace(/\.html$/, ''), url.searchParams); return send('text/html', html) }
    if (url.pathname.startsWith('/w/')) return send('text/javascript', buildPage(url.pathname.slice(1), url.searchParams), 200, { 'service-worker-allowed': '/' })
    if (url.pathname === '/sw.js') return send('text/javascript', buildPage('sw.js', url.searchParams), 200, { 'service-worker-allowed': '/' })
    if (url.pathname === '/blob-ok') return send('text/plain', 'ok')
    send('text/plain', 'fixture')
  })
  const port = await listen(server)
  return { port, log, close: () => { server.close(); server.closeAllConnections?.() } }
}
