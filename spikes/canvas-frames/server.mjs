// Serves the spike pages on two origins (127.0.0.1 and localhost, different ports) so that the
// second one is cross-origin. Paths under /cors/ carry Access-Control-Allow-Origin.
import { readFileSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { html } from './pages.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const TYPES = { '.webm': 'video/webm', '.mp4': 'video/mp4', '.png': 'image/png' }

export async function startServers() {
  const urls = {}
  const listen = (host) =>
    new Promise((res) => {
      const s = createServer((req, rsp) => handle(req, rsp))
      s.listen(0, host, () => res({ s, url: `http://${host}:${s.address().port}` }))
    })
  const a = await listen('127.0.0.1')
  const b = await listen('localhost')
  urls.A = a.url
  urls.B = b.url
  function handle(req, rsp) {
    let { pathname } = new URL(req.url, 'http://x')
    const headers = {}
    if (pathname.startsWith('/cors/')) {
      pathname = pathname.slice(5)
      headers['access-control-allow-origin'] = '*'
    }
    if (pathname === '/reader.js') {
      rsp.writeHead(200, { 'content-type': 'text/javascript' })
      return rsp.end(readFileSync(join(here, 'reader.js')))
    }
    if (pathname.startsWith('/p/')) {
      const body = html(pathname.slice(3), urls)
      rsp.writeHead(body ? 200 : 404, { 'content-type': 'text/html', ...headers })
      return rsp.end(body ?? 'no such kind')
    }
    if (pathname.startsWith('/media/')) {
      const file = join(here, 'media', pathname.slice(7).replace(/[^\w.]/g, ''))
      let size
      try {
        size = statSync(file).size
      } catch {
        rsp.writeHead(404, headers)
        return rsp.end()
      }
      const data = readFileSync(file)
      const type = TYPES[file.slice(file.lastIndexOf('.'))]
      const m = /bytes=(\d*)-(\d*)/.exec(req.headers.range ?? '')
      if (m) {
        const start = Number(m[1] || 0)
        const end = m[2] ? Number(m[2]) : size - 1
        rsp.writeHead(206, { ...headers, 'content-type': type, 'accept-ranges': 'bytes', 'content-range': `bytes ${start}-${end}/${size}`, 'content-length': end - start + 1 })
        return rsp.end(data.subarray(start, end + 1))
      }
      rsp.writeHead(200, { ...headers, 'content-type': type, 'accept-ranges': 'bytes', 'content-length': size })
      return rsp.end(data)
    }
    rsp.writeHead(404)
    rsp.end()
  }
  return { urls, close: () => Promise.all([a, b].map((x) => new Promise((r) => x.s.close(r)))) }
}
