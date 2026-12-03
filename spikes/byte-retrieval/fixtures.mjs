// The two-origin test site. Every response body is remembered, so retrieved bytes can be graded.
import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'

const GIF = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64')
// Decoders ignore bytes after the GIF trailer, so a tail makes each image unique or large.
export const gif = (tag, size = 0) => {
  const head = Buffer.concat([GIF, Buffer.from(tag)])
  return size > head.length ? Buffer.concat([head, Buffer.alloc(size - head.length, 7)]) : head
}
// A system font read at run time; no font is stored in the repository.
const FONT = readFileSync(process.env.FONT ?? '/System/Library/Fonts/Supplemental/Courier New.ttf')

function wav(seconds) {
  const data = 8000 * seconds
  const b = Buffer.alloc(44 + data, 128)
  b.write('RIFF', 0); b.writeUInt32LE(36 + data, 4); b.write('WAVEfmt ', 8)
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22)
  b.writeUInt32LE(8000, 24); b.writeUInt32LE(8000, 28); b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34)
  b.write('data', 36); b.writeUInt32LE(data, 40)
  return b
}

export async function site() {
  const state = { served: new Map(), hits: new Map(), log: [] }
  let A, B, C
  const html = (body) => ({ type: 'text/html; charset=utf-8', body: `<!doctype html><meta charset=utf-8>${body}` })
  const css = (body, extra) => ({ type: 'text/css', body, ...extra })
  const js = (body) => ({ type: 'text/javascript', body })

  const face = (name, src) => `@font-face{font-family:${name};src:url(${src})}.${name}{font-family:${name}}`

  const pages = {
    // Filled in by the large-body run.
    '/large.html': () => ({ ...html(state.page ?? ''), cache: 'no-store' }),
    '/main.html': () => html(`<link rel=stylesheet href=/style.css><link rel=stylesheet href=${B}/cross.css>
      <link rel=stylesheet href=/latin1.css><link rel=stylesheet href=/gzip.css>
      <link rel=preload as=image href=/preload.gif>
      <style>${face('f1', '/font.ttf')}${face('f2', `${B}/font.ttf`)}</style>
      <p class=f1>one</p><p class=f2>two</p><p class="bg latin">x</p>
      <div style="width:9px;height:9px;background:url(/inline-bg.gif)"></div>
      <img src=/img.gif><img src=/img.gif><img src=${B}/cross.gif><img src=/r1><img src=/chain1><img src=/rx>
      <img src=/nostore.gif><img src=${B}/nostore.gif><img src=/missing.gif>
      <img src=${B}/vary.gif><img src=${B}/referer.gif>
      <svg width=9 height=9><use href=/sprite.svg#s></use></svg>
      <audio src=/audio.wav preload=auto></audio><audio src=/chunked.wav preload=auto></audio>
      <script src=/script.js></script>
      <iframe src=/frame.html></iframe><iframe src=${B}/oop.html></iframe>
      <iframe sandbox src=/sandbox.html></iframe><iframe src=/csp.html></iframe>`),
    '/style.css': () => css(`@import "/imported.css"; .bg{width:9px;height:9px;background:url(/bg.gif)} .nobody{background:url(/unused.gif)}`),
    '/imported.css': () => css('body{margin:1px}'),
    '/cross.css': () => css('body{padding:1px}'),
    '/latin1.css': () => css(Buffer.from('.latin::after{content:"caf\xe9"}', 'latin1'), { type: 'text/css; charset=iso-8859-1' }),
    '/gzip.css': () => css('body{color:#111}'.repeat(200), { gzip: true }),
    '/script.js': () => js(`
      fetch('/data.json').then(r => r.text())
      fetch('/slice.bin', {headers: {Range: 'bytes=100-199'}}).then(r => r.arrayBuffer())
      window.keep = new Worker('/worker.js')
      const bytes = Uint8Array.from(atob('${GIF.toString('base64')}'), c => c.charCodeAt(0))
      const made = URL.createObjectURL(new Blob([bytes, 'made-blob'], {type: 'image/gif'}))
      const add = (src, id) => { const i = new Image(); i.id = id; i.src = src; document.body.append(i) }
      add(made, 'made')
      fetch('/for-blob.gif').then(r => r.blob()).then(b => add(URL.createObjectURL(b), 'fetched'))`),
    '/data.json': () => ({ type: 'application/json', body: '{"k":"v"}' }),
    '/worker.js': () => js(`importScripts('/dep.js'); fetch('/worker-data.bin').then(r => r.arrayBuffer());
      fetch('${B}/worker-cross.bin').then(r => r.arrayBuffer())`),
    '/dep.js': () => js('self.dep = 1'),
    '/frame.html': () => html('<img src=/frame.gif>'),
    '/oop.html': () => html(`<link rel=stylesheet href=/oop.css><img src=/oop.gif><img src=/oop-nostore.gif>
      <iframe src=${A}/nested.html></iframe><iframe src=${C}/third.html></iframe>`),
    '/oop.css': () => css('body{margin:2px}'),
    '/nested.html': () => html('<img src=/nested.gif>'),
    '/third.html': () => html('<img src=/third.gif>'),
    '/sandbox.html': () => html('<img src=/sandbox.gif>'),
    '/csp.html': () => ({ ...html('<img src=/csp.gif>'), headers: { 'content-security-policy': "default-src 'none'; img-src 'self'" } }),
    '/sprite.svg': () => ({ type: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg"><symbol id="s"><rect width="9" height="9"/></symbol></svg>' }),
    // Service worker pages.
    '/sw-setup.html': () => html(`<script>navigator.serviceWorker.register('/sw.js')</script>`),
    '/sw.js': () => js(`
      const gif = (tag) => new Response(new Blob([Uint8Array.from(atob('${GIF.toString('base64')}'), c => c.charCodeAt(0)), tag]), {headers: {'content-type': 'image/gif'}})
      addEventListener('install', e => { skipWaiting(); e.waitUntil(caches.open('c').then(async c => c.put('/sw/cached.gif', await fetch('/sw-cache-source.gif')))) })
      addEventListener('activate', e => e.waitUntil(clients.claim()))
      addEventListener('fetch', e => {
        const p = new URL(e.request.url).pathname
        if (p === '/sw/synth.gif') e.respondWith(gif('synth'))
        if (p === '/sw/synth.css') e.respondWith(new Response('body{margin:3px}', {headers: {'content-type': 'text/css'}}))
        if (p === '/sw/cached.gif') e.respondWith(caches.match('/sw/cached.gif'))
        if (p === '/sw/pass.gif') e.respondWith(fetch(e.request))
      })`),
    '/sw/page.html': () => html('<link rel=stylesheet href=/sw/synth.css><img src=/sw/synth.gif><img src=/sw/cached.gif><img src=/sw/pass.gif><img src=/sw/untouched.gif>'),
    // Cache pages: the second page reuses everything the first one loaded.
    '/cache1.html': () => cachePage(), '/cache2.html': () => cachePage(),
    '/c/style.css': () => css(`.bg{width:9px;height:9px;background:url(/c/bg.gif)}`, { cache: 'max-age=3600' }),
    '/c/script.js': () => ({ ...js('1'), cache: 'max-age=3600' }),
  }
  const cachePage = () => ({ ...html(`<link rel=stylesheet href=/c/style.css><style>${face('c1', '/c/font.ttf')}</style>
    <p class="c1 bg">x</p><img src=/c/img.gif><img src=${B}/c/cross.gif><img src=/c/etag.gif><script src=/c/script.js></script>`), cache: 'no-store' })

  function handle(req, res) {
    const url = `http://${req.headers.host}${req.url}`
    const path = req.url.split('?')[0]
    const n = (state.hits.get(url) ?? 0) + 1
    state.hits.set(url, n)
    state.log.push({ url, cookie: req.headers.cookie ?? null, range: req.headers.range ?? null })
    const redirects = { '/r1': '/redirected.gif', '/chain1': '/chain2', '/chain2': '/chain-final.gif', '/rx': `${B}/rx-final.gif` }
    if (redirects[path]) {
      res.writeHead(302, { location: redirects[path], 'cache-control': 'no-store' })
      return res.end()
    }
    // Image hosts negotiate formats on Accept, and some refuse requests without a Referer.
    if (path === '/referer.gif' && !req.headers.referer) {
      res.writeHead(403, { 'cache-control': 'no-store' })
      return res.end()
    }
    let r = pages[path]?.()
    if (path === '/vary.gif') {
      r = { type: 'image/gif', body: gif(`accept ${req.headers.accept ?? 'none'}`), headers: { vary: 'accept' } }
    }
    if (path === '/referer.gif') r = { type: 'image/gif', body: gif(path), cache: 'no-store' }
    if (!r) {
      if (path.endsWith('.ttf')) r = { type: 'font/ttf', body: Buffer.concat([FONT]), cache: path.startsWith('/c/') ? 'max-age=3600' : undefined }
      else if (path === '/audio.wav' || path === '/chunked.wav') r = { type: 'audio/wav', body: wav(path === '/audio.wav' ? 4 : 120) }
      else if (path === '/slice.bin') r = { type: 'application/octet-stream', body: Buffer.from(Array.from({ length: 1000 }, (_, i) => i % 251)) }
      else if (path.startsWith('/big/')) r = { type: 'image/gif', body: gif(path, Number(path.split('/')[2]) * 1048576) }
      else if (path.endsWith('.bin')) r = { type: 'application/octet-stream', body: Buffer.from(`bytes of ${path}`) }
      // A no-store image differs on every request, so a refetch cannot pass for the displayed bytes.
      else if (path.includes('nostore')) r = { type: 'image/gif', body: gif(`${path} hit ${n}`), cache: 'no-store' }
      else if (path.endsWith('.gif') || path.startsWith('/sw/')) r = { type: 'image/gif', body: gif(url), cache: path.startsWith('/c/') ? 'max-age=3600' : undefined }
      else { res.writeHead(404); return res.end() }
    }
    let body = Buffer.from(r.body)
    if (n === 1 || !state.served.has(url)) state.served.set(url, body)
    const headers = { 'content-type': r.type, 'cache-control': r.cache ?? 'max-age=600', ...r.headers }
    if (path === '/c/etag.gif') {
      headers['cache-control'] = 'no-cache'
      headers.etag = '"v1"'
      if (req.headers['if-none-match'] === '"v1"') { res.writeHead(304, headers); return res.end() }
    }
    if (req.headers.origin) {
      headers['access-control-allow-origin'] = req.headers.origin
      headers['access-control-allow-credentials'] = 'true'
    }
    let status = path === '/missing.gif' ? 404 : 200
    const range = /bytes=(\d+)-(\d*)/.exec(req.headers.range ?? '')
    if (range && /\.(wav|bin)$/.test(path)) {
      const from = Number(range[1])
      let to = range[2] ? Number(range[2]) : body.length - 1
      if (path === '/chunked.wav') to = Math.min(to, from + 65535)
      headers['content-range'] = `bytes ${from}-${to}/${body.length}`
      headers['accept-ranges'] = 'bytes'
      body = body.subarray(from, to + 1)
      status = 206
    }
    if (r.gzip) { body = gzipSync(body); headers['content-encoding'] = 'gzip' }
    headers['content-length'] = body.length
    res.writeHead(status, headers)
    res.end(body)
  }

  const servers = [createServer(handle), createServer(handle)]
  for (const s of servers) await new Promise((r) => s.listen(0, '127.0.0.1', r))
  A = `http://127.0.0.1:${servers[0].address().port}`
  B = `http://localhost:${servers[1].address().port}`
  C = `http://c.localhost:${servers[1].address().port}`
  return {
    A, B, C, state, GIF, FONT,
    reset() { state.served.clear(); state.hits.clear(); state.log.length = 0 },
    close() { for (const s of servers) { s.closeAllConnections(); s.close() } },
  }
}
