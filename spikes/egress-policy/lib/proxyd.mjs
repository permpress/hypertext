// Spike code. A SOCKS5 proxy with an injected resolver stub and connector. Runs under node or bun.
// argv[2] = JSON config {mode, stub, routes, allowPrivate, requireAuth}. Logs one JSON line per decision.
import { connect, createServer } from 'node:net'
import { isPublicAddress, isLoopback } from './classify.mjs'
import { makeStub } from './stub.mjs'

const config = JSON.parse(process.argv[2])
const { mode = 'checked', stub = {}, routes = {}, requireAuth = false } = config
const stubber = makeStub(stub)
const out = (o) => process.stdout.write(`${JSON.stringify({ t: Date.now(), ...o })}\n`)

function lookup(name) {
  const n = stubber.calls.get(name.toLowerCase().replace(/\.$/, '')) ?? 0
  return { n, answers: stubber.lookup(name) }
}

// The only connector: a "public" test address is rerouted to a fixture on loopback; loopback is only
// reachable when the mode allows it; every other address throws, so nothing leaves this machine.
function connectTo(address, port) {
  const route = routes[address]
  let local
  if (route) local = route[String(port)] ?? route['*']
  else if (isLoopback(address) && (mode === 'bad' || config.allowPrivate)) local = port
  if (local === undefined) throw new Error(`connector refuses ${address}:${port}`)
  return connect(local, '127.0.0.1')
}

const REFUSE = Buffer.from([5, 2, 0, 1, 0, 0, 0, 0, 0, 0]) // 2 = not allowed by ruleset
const UNREACH = Buffer.from([5, 4, 0, 1, 0, 0, 0, 0, 0, 0])
const OK = Buffer.from([5, 0, 0, 1, 0, 0, 0, 0, 0, 0])
let id = 0

const server = createServer((sock) => {
  const conn = ++id
  sock.on('error', () => sock.destroy())
  let buf = Buffer.alloc(0)
  let stage = 0
  const on = (chunk) => {
    buf = Buffer.concat([buf, chunk])
    if (stage === 0) {
      if (buf.length < 2 || buf.length < 2 + buf[1]) return
      const methods = [...buf.subarray(2, 2 + buf[1])]
      buf = buf.subarray(2 + buf[1])
      if (requireAuth) {
        if (!methods.includes(2)) { out({ conn, event: 'no-auth-offered', methods }); sock.end(Buffer.from([5, 0xff])); return }
        sock.write(Buffer.from([5, 2])); stage = 1
      } else if (methods.includes(0)) { sock.write(Buffer.from([5, 0])); stage = 2 }
      else { out({ conn, event: 'no-noauth', methods }); sock.end(Buffer.from([5, 0xff])); return }
    }
    if (stage === 1) {
      if (buf.length < 2 || buf.length < 3 + buf[1] + buf[2 + buf[1]]) return
      const u = buf.toString('latin1', 2, 2 + buf[1]); const pl = buf[2 + buf[1]]
      const p = buf.toString('latin1', 3 + buf[1], 3 + buf[1] + pl)
      buf = buf.subarray(3 + buf[1] + pl)
      const ok = u === requireAuth.user && p === requireAuth.pass
      out({ conn, event: 'auth', ok })
      sock.write(Buffer.from([1, ok ? 0 : 1])); if (!ok) { sock.end(); return }
      stage = 2
    }
    if (stage === 2) {
      if (buf.length < 5) return
      const [, cmd, , atyp] = buf
      let name, end
      if (atyp === 3) { end = 5 + buf[4] + 2; if (buf.length < end) return; name = buf.toString('latin1', 5, 5 + buf[4]) }
      else if (atyp === 1) { end = 10; if (buf.length < end) return; name = [...buf.subarray(4, 8)].join('.') }
      else if (atyp === 4) { end = 22; if (buf.length < end) return; const w = []; for (let i = 0; i < 8; i++) w.push(buf.readUInt16BE(4 + i * 2).toString(16)); name = w.join(':') }
      else { out({ conn, event: 'bad-atyp', atyp }); sock.end(REFUSE); return }
      const port = buf.readUInt16BE(end - 2)
      const early = buf.subarray(end)
      sock.removeListener('data', on); sock.pause()
      decide({ conn, cmd, atyp, name, port, early })
    }
  }
  sock.on('data', on)
  function decide({ conn, cmd, atyp, name, port, early }) {
    const entry = { conn, event: 'request', cmd, atyp, name, port }
    if (cmd !== 1) { out({ ...entry, decision: 'refuse', reason: 'command' }); return sock.end(REFUSE) }
    if (port === 0) { out({ ...entry, decision: 'refuse', reason: 'port0' }); return sock.end(REFUSE) }
    const bare = name.toLowerCase().replace(/\.$/, '')
    let answers
    let lookups
    if (config.allowPrivate !== true && (bare === 'localhost' || bare.endsWith('.localhost') || bare === '')) {
      out({ ...entry, decision: 'refuse', reason: 'localhost-name' }); return sock.end(REFUSE)
    }
    if (atyp !== 3 || /^[\d.]+$|:/.test(bare)) answers = [bare]
    else { const r = lookup(name); answers = r.answers; lookups = r.n + 1 }
    if (answers.length === 0) { out({ ...entry, answers, decision: 'refuse', reason: 'unresolvable' }); return sock.end(UNREACH) }
    const verdicts = answers.map((a) => isPublicAddress(a))
    if (config.allowPrivate !== true && mode !== 'filter' && verdicts.includes(false)) {
      out({ ...entry, answers, lookups, decision: 'refuse', reason: 'private-answer' }); return sock.end(REFUSE)
    }
    let usable = answers
    if (mode === 'filter') usable = answers.filter((a, i) => verdicts[i])
    if (usable.length === 0) { out({ ...entry, answers, decision: 'refuse', reason: 'filtered-empty' }); return sock.end(REFUSE) }
    // good: connect to the checked address. bad: connect by name, which looks the name up again.
    let target = usable[0]
    if (mode === 'bad') { const again = lookup(name); target = again.answers[0] }
    let up
    try { up = connectTo(target, port) } catch (e) { out({ ...entry, answers, decision: 'refuse', reason: String(e.message) }); return sock.end(UNREACH) }
    up.on('error', () => sock.destroy())
    up.on('connect', () => {
      out({ ...entry, answers, lookups, decision: 'allow', connectedTo: target })
      sock.write(OK); up.write(early); sock.resume(); sock.pipe(up); up.pipe(sock)
    })
    sock.on('close', () => up.destroy())
  }
})
server.listen(0, '127.0.0.1', () => out({ event: 'listening', port: server.address().port, runtime: typeof Bun !== 'undefined' ? `bun ${Bun.version}` : `node ${process.version}` }))
