// Which candidate really stops cookies? The test server is the judge.
import { createServer } from 'node:http'
import { createHash } from 'node:crypto'
import { launch, sleep } from './cdp.mjs'
import { openTab } from './tab.mjs'
import { candidates } from './cookie-methods.mjs'
import { networkLoad } from './methods.mjs'

const GIF = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64')
let log = []
let A, B, C

const routes = (path, url) => {
  if (path === '/page') return ['text/html', `<!doctype html><link rel=stylesheet href=/css>
    <img src=/img><img src=${B}/img><img src=${B}/redirect><iframe src=${B}/frame></iframe>
    <script>
      document.cookie = 'js_doc=1; path=/'
      fetch('/fetch'); fetch('${B}/fetch-cors', {credentials: 'include'})
      navigator.sendBeacon('/beacon', 'x')
      new Worker('/worker.js')
      new WebSocket('${A.replace('http', 'ws')}/ws')
      new EventSource('/events')
      if (window.cookieStore) cookieStore.set('js_store', '1').catch(() => {})
      navigator.serviceWorker.register('/sw.js')
    </script>`]
  if (path === '/frame') return ['text/html', `<img src=/frame-img><iframe src=${C}/inner></iframe>
    <script>fetch('/frame-fetch'); document.cookie = 'js_frame=1; SameSite=None; Secure'</script>`]
  if (path === '/inner') return ['text/html', `<img src=${A}/inner-img><img src=/own-img>`]
  if (path === '/css') return ['text/css', 'body{background:url(/css-img)}']
  if (path === '/worker.js') return ['text/javascript', `fetch('/worker-fetch'); importScripts('/imported.js')`]
  if (path === '/sw.js') return ['text/javascript', `fetch('/sw-fetch', {credentials: 'include'})`]
  if (path.endsWith('.js') || path === '/imported.js') return ['text/javascript', '0']
  return ['image/gif', GIF]
}

function handle(req, res) {
  const path = req.url.split('?')[0]
  const origin = `http://${req.headers.host}`
  const name = path.slice(1).replace(/\W/g, '_')
  log.push({ origin, path, cookie: req.headers.cookie ?? null })
  const headers = {
    'set-cookie': [`s_${name}=1; Path=/; SameSite=None; Secure`, `l_${name}=1; Path=/`],
    'cache-control': 'no-store',
  }
  if (req.headers.origin) {
    headers['access-control-allow-origin'] = req.headers.origin
    headers['access-control-allow-credentials'] = 'true'
  }
  if (path === '/redirect') {
    res.writeHead(302, { ...headers, location: '/redirected' })
    return res.end()
  }
  if (path === '/events') {
    res.writeHead(200, { ...headers, 'content-type': 'text/event-stream' })
    return res.end('retry: 100000\ndata: x\n\n')
  }
  const [type, body] = routes(path)
  res.writeHead(200, { ...headers, 'content-type': type })
  res.end(body)
}

function upgrade(req, socket) {
  log.push({ origin: `http://${req.headers.host}`, path: '/ws', cookie: req.headers.cookie ?? null })
  const accept = createHash('sha1').update(req.headers['sec-websocket-key'] +
    '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64')
  socket.end('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n' +
    `Sec-WebSocket-Accept: ${accept}\r\nSet-Cookie: s_ws=1; Path=/\r\n\r\n`)
}

const servers = [createServer(handle), createServer(handle)]
for (const s of servers) { s.on('upgrade', upgrade); await new Promise((r) => s.listen(0, '127.0.0.1', r)) }
A = `http://127.0.0.1:${servers[0].address().port}`
B = `http://localhost:${servers[1].address().port}`
C = `http://c.localhost:${servers[1].address().port}`

const names = process.argv.slice(2)
for (const [name, c] of Object.entries(candidates)) {
  if (names.length && !names.some((n) => name.includes(n))) continue
  for (const javascript of [true, false]) {
    log = []
    const browser = await launch({ prefs: c.prefs })
    const seeds = [A, B, C].flatMap((url) => [
      { name: 'seed_none', value: '1', url, sameSite: 'None', secure: true },
      { name: 'seed_lax', value: '1', url },
    ])
    // CONTEXT=new repeats the run inside Target.createBrowserContext.
    const contextId = process.env.CONTEXT === 'new'
      ? (await browser.cdp.send('Target.createBrowserContext')).browserContextId : undefined
    const jar = async () => (await browser.cdp.send('Storage.getCookies', { browserContextId: contextId })).cookies
    await browser.cdp.send('Storage.setCookies', { cookies: seeds, browserContextId: contextId })
    const seeded = (await jar()).length
    await c.prepare?.(browser, [A, B, C])
    const tab = await openTab(browser, { javascript, ...c, contextId, serviceWorkers: true })
    await tab.goto(`${A}/page`, { quietMs: 1500 })
    await sleep(500)
    // A browser-side load, with credentials asked for and not asked for.
    const send = (m, p, t) => tab.send(m, p, tab.sessionId, t)
    const tree = await tab.send('Page.getFrameTree')
    for (const includeCredentials of [true, false]) {
      await networkLoad(send, tree.frameTree.frame.id, `${A}/loaded-${includeCredentials}`,
        { disableCache: true, includeCredentials })
    }
    const probe = !javascript ? { result: {} } : await tab.send('Runtime.evaluate', { awaitPromise: true, returnByValue: true,
      expression: `(async () => {
        const out = {}
        const check = async (name, f) => { try { await f(); out[name] = 'works' } catch (e) { out[name] = e.name } }
        await check('localStorage', () => localStorage.setItem('k', '1'))
        await check('sessionStorage', () => sessionStorage.setItem('k', '1'))
        await check('indexedDB', () => new Promise((r, j) => { const q = indexedDB.open('d'); q.onsuccess = r; q.onerror = () => j(q.error) }))
        await check('cacheStorage', () => caches.open('c'))
        return out })()` })
    const after = await jar()
    const stored = after.filter((k) => !k.name.startsWith('seed_')).map((k) => `${k.domain}:${k.name}`)
    const sent = log.filter((l) => l.cookie)
    console.log(JSON.stringify({
      method: name, javascript, context: process.env.CONTEXT ?? 'default', seeded, serverRequests: log.length,
      requestsWithCookie: sent.length, cookiesStored: stored.length,
      sentOn: [...new Set(sent.map((l) => l.path))].sort(),
      storedNames: [...new Set(after.filter((k) => !k.name.startsWith('seed_')).map((k) => k.name))].sort(),
      paths: [...new Set(log.map((l) => l.path))].sort(),
      storageApis: probe.result.value,
      swRegistered: log.some((l) => l.path === '/sw.js'),
      setupErrors: [...new Set(tab.setupErrors)],
    }))
    await browser.close()
  }
}
for (const s of servers) { s.closeAllConnections(); s.close() }
