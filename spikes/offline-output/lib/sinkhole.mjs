// A local SOCKS5 proxy that answers everything itself. Browsers send it host
// names, so it records every connection, including ones that carry no request.
import net from 'node:net'

export async function sinkhole() {
  const log = []
  const sockets = new Set()
  const server = net.createServer((s) => {
    sockets.add(s)
    s.on('close', () => sockets.delete(s))
    s.on('error', () => {})
    const entry = { host: null, request: null }
    log.push(entry)
    let buf = Buffer.alloc(0), state = 'greet'
    s.on('data', (d) => {
      buf = Buffer.concat([buf, d])
      if (state === 'greet' && buf.length >= 2 && buf.length >= 2 + buf[1]) {
        if (buf[0] !== 5) { state = 'http' } else { buf = buf.subarray(2 + buf[1]); s.write(Buffer.from([5, 0])); state = 'connect' }
      }
      if (state === 'connect' && buf.length >= 7) {
        const type = buf[3]
        const len = type === 3 ? 5 + buf[4] + 2 : type === 1 ? 10 : 22
        if (buf.length < len) return
        const host = type === 3 ? buf.subarray(5, 5 + buf[4]).toString() : [...buf.subarray(4, len - 2)].join('.')
        entry.host = `${host}:${buf.readUInt16BE(len - 2)}`
        buf = buf.subarray(len)
        s.write(Buffer.from([5, 0, 0, 1, 0, 0, 0, 0, 0, 0]))
        state = 'http'
      }
      if (state === 'http' && buf[0] === 0x16) { entry.tls = true; s.destroy(); return }
      if (state === 'http' && buf.includes('\r\n\r\n')) {
        entry.request = buf.toString('latin1').split('\r\n')[0]
        buf = Buffer.alloc(0)
        const body = '<!doctype html><title>sinkhole</title>'
        s.end(`HTTP/1.1 200 OK\r\nContent-Type: text/html\r\nContent-Length: ${body.length}\r\nConnection: close\r\n\r\n${body}`)
      }
    })
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  return {
    port: server.address().port, log,
    close: () => { for (const s of sockets) s.destroy(); server.close() },
  }
}
