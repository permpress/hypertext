// Runtime comparison, no browser: classifier, dns.lookup, BlockList and the proxy's SOCKS5 behaviour,
// under whichever runtime runs this file. Usage: <runtime> runtime.mjs
import { spawn } from 'node:child_process'
import { connect, BlockList } from 'node:net'
import { createServer } from 'node:http'
import { lookup } from 'node:dns/promises'
import { isPublicAddress } from './lib/classify.mjs'
import { STUB, PUB1 } from './cases.mjs'

const rt = typeof Bun !== 'undefined' ? `bun ${Bun.version}` : `node ${process.version}`
const out = { runtime: rt }

// 1. Classifier table: [address, expectedPublic]
const table = [
  ['8.8.8.8', true], ['93.184.216.34', true], ['1.1.1.1', true], ['2606:4700:4700::1111', true],
  ['0.0.0.0', false], ['0.255.255.255', false], ['1.0.0.0', true], ['10.0.0.1', false], ['9.255.255.255', true], ['11.0.0.0', true],
  ['100.64.0.1', false], ['100.63.255.255', true], ['100.127.255.255', false], ['100.128.0.0', true],
  ['127.0.0.1', false], ['127.255.255.255', false], ['126.255.255.255', true], ['128.0.0.0', true],
  ['169.254.169.254', false], ['169.253.255.255', true], ['169.255.0.0', true],
  ['172.15.255.255', true], ['172.16.0.0', false], ['172.31.255.255', false], ['172.32.0.0', true],
  ['192.0.0.1', false], ['192.0.2.1', false], ['192.0.1.1', true], ['192.168.1.1', false], ['192.167.255.255', true], ['192.169.0.0', true],
  ['198.17.255.255', true], ['198.18.0.0', false], ['198.19.255.255', false], ['198.20.0.0', true], ['198.51.100.7', false], ['203.0.113.9', false],
  ['223.255.255.255', true], ['224.0.0.1', false], ['240.0.0.1', false], ['255.255.255.255', false],
  ['::', false], ['::1', false], ['::ffff:127.0.0.1', false], ['::ffff:7f00:1', false], ['::ffff:8.8.8.8', true], ['::ffff:808:808', true],
  ['::127.0.0.1', false], ['::8.8.8.8', true], ['64:ff9b::7f00:1', false], ['64:ff9b::808:808', true], ['2002:7f00:1::', false], ['2002:808:808::', true],
  ['fc00::1', false], ['fdff::1', false], ['fe80::1', false], ['fec0::1', false], ['ff02::1', false], ['2001:db8::1', false], ['2001::1', false], ['100::1', false],
  ['::ffff:169.254.169.254', false], ['fd00:ec2::254', false], ['not-an-address', false],
]
out.classifier = { total: table.length, wrong: table.filter(([a, e]) => isPublicAddress(a) !== e).map(([a, e]) => `${a} expected ${e}`) }

// 2. dns.lookup behaviour (system resolver, local names only)
const tries = [
  ['localhost', {}], ['localhost', { all: true }], ['localhost', { all: true, verbatim: true }], ['localhost', { all: true, family: 4 }],
  ['localhost', { all: true, family: 6 }], ['localhost.', { all: true }], ['127.1', { all: true }], ['2130706433', { all: true }],
  ['0x7f000001', { all: true }], ['::1', { all: true }], ['::ffff:127.0.0.1', { all: true }], ['127.0.0.1', { all: true, family: 6 }],
]
out.dns = []
for (const [name, opts] of tries) {
  try { const r = await lookup(name, opts); out.dns.push(`${name} ${JSON.stringify(opts)} -> ${JSON.stringify(r)}`) } catch (e) { out.dns.push(`${name} ${JSON.stringify(opts)} -> ERR ${e.code ?? e.message}`) }
}

// 3. BlockList behaviour
const bl = new BlockList(); bl.addSubnet('127.0.0.0', 8, 'ipv4'); bl.addAddress('::1', 'ipv6'); bl.addSubnet('::ffff:7f00:0', 104, 'ipv6')
const chk = (a, f) => { try { return bl.check(a, f) } catch (e) { return `ERR ${e.code}` } }
out.blocklist = { v4: chk('127.0.0.1', 'ipv4'), v4AsV6: chk('127.0.0.1', 'ipv6'), mapped: chk('::ffff:127.0.0.1', 'ipv6'), mappedHex: chk('::ffff:7f00:1', 'ipv6'), loop6: chk('::1', 'ipv6'), mappedWithV4Family: chk('::ffff:127.0.0.1', 'ipv4'), mappedPublic: chk('::ffff:8.8.8.8', 'ipv6'), rulesLen: bl.rules.length }

// 4. The proxy under this runtime, driven by a plain SOCKS5 client
const web = createServer((q, r) => r.end('public-fixture'))
await new Promise((r) => web.listen(0, '127.0.0.1', r))
const wport = web.address().port
const cfg = { stub: STUB, routes: { [PUB1]: { [wport]: wport, '*': wport } } }
const proxyLog = []
const px = spawn(process.execPath, [new URL('./lib/proxyd.mjs', import.meta.url).pathname, JSON.stringify(cfg)], { stdio: ['ignore', 'pipe', 'inherit'] })
let buf = ''; px.stdout.on('data', (c) => { buf += c; let i; while ((i = buf.indexOf('\n')) >= 0) { proxyLog.push(JSON.parse(buf.slice(0, i))); buf = buf.slice(i + 1) } })
while (!proxyLog.some((l) => l.event === 'listening')) await new Promise((r) => setTimeout(r, 20))
const listening = proxyLog.find((l) => l.event === 'listening'); out.proxyRuntime = listening.runtime
const pport = listening.port

function socks({ methods = [0], cmd = 1, atyp = 3, host, port, get = true }) {
  return new Promise((resolve) => {
    const s = connect(pport, '127.0.0.1'); let stage = 0; let got = Buffer.alloc(0); let reply
    const t = setTimeout(() => { s.destroy(); resolve({ reply: 'timeout' }) }, 4000)
    s.on('error', () => {})
    s.on('connect', () => s.write(Buffer.from([5, methods.length, ...methods])))
    s.on('data', (d) => {
      got = Buffer.concat([got, d])
      if (stage === 0 && got.length >= 2) {
        if (got[1] === 0xff) { clearTimeout(t); s.destroy(); return resolve({ reply: 'no-acceptable-method' }) }
        got = got.subarray(2); stage = 1
        let addr
        if (atyp === 3) addr = Buffer.concat([Buffer.from([host.length]), Buffer.from(host)])
        else if (atyp === 1) addr = Buffer.from(host.split('.').map(Number))
        else { const b = Buffer.alloc(16); b[15] = 1; addr = b }
        const p = Buffer.alloc(2); p.writeUInt16BE(port)
        s.write(Buffer.concat([Buffer.from([5, cmd, 0, atyp]), addr, p, get ? Buffer.from(`GET / HTTP/1.0\r\nHost: x\r\n\r\n`) : Buffer.alloc(0)]))
      }
      if (stage === 1 && got.length >= 10) { reply = got[1]; got = got.subarray(10); stage = 2; if (reply !== 0) { clearTimeout(t); s.destroy(); resolve({ reply }) } }
      if (stage === 2 && /public-fixture/.test(got.toString())) { clearTimeout(t); s.destroy(); resolve({ reply: 0, body: 'public-fixture' }) }
    })
    s.on('close', () => { clearTimeout(t); resolve({ reply: reply ?? 'closed' }) })
  })
}
const cases = {
  'public name CONNECT': { host: 'public.test', port: wport },
  'private name CONNECT': { host: 'private.test', port: wport },
  'IPv4 literal as ATYP 1 (127.0.0.1)': { atyp: 1, host: '127.0.0.1', port: wport },
  'IPv4 literal as name (127.0.0.1)': { host: '127.0.0.1', port: wport },
  'IPv6 literal ATYP 4 (::1)': { atyp: 4, host: '::1', port: wport },
  'localhost name': { host: 'localhost', port: wport },
  'localhost. name': { host: 'localhost.', port: wport },
  'foo.localhost name': { host: 'foo.localhost', port: wport },
  'BIND': { cmd: 2, host: 'public.test', port: wport },
  'UDP ASSOCIATE': { cmd: 3, host: 'public.test', port: wport },
  'port 0': { host: 'public.test', port: 0 },
  'no-auth not offered (user/pass only)': { methods: [2], host: 'public.test', port: wport },
  'name with no answer': { host: 'nxdomain.test', port: wport },
  'mixed answers (public + loopback)': { host: 'mixed.test', port: wport },
  'trailing dot public name': { host: 'public.test.', port: wport },
}
out.socks = {}
for (const [k, v] of Object.entries(cases)) out.socks[k] = (await socks(v)).reply
// 1,000 at once, private; then a public one must still work.
const burst = await Promise.all(Array.from({ length: 1000 }, () => socks({ host: 'private.test', port: wport, get: false })))
const others = {}; for (const b of burst) if (b.reply !== 2) others[b.reply] = (others[b.reply] ?? 0) + 1
out.burst1000 = { refused: burst.filter((b) => b.reply === 2).length, otherReplies: others, proxyDecisions: proxyLog.filter((l) => l.event === 'request' && l.name === 'private.test').length, publicAfter: (await socks({ host: 'public.test', port: wport })).reply }
let wavesRefused = 0
for (let w = 0; w < 10; w++) wavesRefused += (await Promise.all(Array.from({ length: 100 }, () => socks({ host: 'private.test', port: wport, get: false })))).filter((b) => b.reply === 2).length
out.burst1000.in10WavesOf100Refused = wavesRefused
await new Promise((r) => setTimeout(r, 400))
out.burst1000.proxyDecisionsAfterAll = proxyLog.filter((l) => l.event === 'request' && l.name === 'private.test').length
px.kill(); web.close()
console.log(JSON.stringify(out, null, 1))
process.exit(0)
