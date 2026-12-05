// Spike code (never merged). A public/non-public address classifier from the C8b proposal.
import { BlockList, isIP } from 'node:net'

const v4 = [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15],
  ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
]
const v6 = [
  ['::', 128], ['::1', 128], ['64:ff9b::', 96], ['100::', 64], ['2001::', 32], ['2001:db8::', 32],
  ['2002::', 16], ['fc00::', 7], ['fe80::', 10], ['fec0::', 10], ['ff00::', 8],
]
const list = new BlockList()
for (const [a, p] of v4) list.addSubnet(a, p, 'ipv4')
for (const [a, p] of v6) list.addSubnet(a, p, 'ipv6')

/** The IPv4 address embedded in a mapped, compatible, NAT64 or 6to4 IPv6 address, else undefined. */
function embeddedV4(address) {
  const words = expandV6(address)
  if (!words) return undefined
  const [a, b, c, d, e, f, g, h] = words
  const quad = (x, y) => `${x >> 8}.${x & 255}.${y >> 8}.${y & 255}`
  if (a === 0 && b === 0 && c === 0 && d === 0 && e === 0 && (f === 0xffff || f === 0)) return quad(g, h)
  if (a === 0x64 && b === 0xff9b && c === 0 && d === 0 && e === 0 && f === 0) return quad(g, h)
  if (a === 0x2002) return quad(b, c)
  return undefined
}

function expandV6(address) {
  let text = address.toLowerCase()
  const dotted = text.match(/^(.*:)(\d+\.\d+\.\d+\.\d+)$/)
  if (dotted) {
    const o = dotted[2].split('.').map(Number)
    text = dotted[1] + (((o[0] << 8) | o[1]).toString(16)) + ':' + (((o[2] << 8) | o[3]).toString(16))
  }
  const [head, tail] = text.split('::')
  const h = head ? head.split(':') : []
  const t = tail === undefined ? [] : tail ? tail.split(':') : []
  if (tail === undefined && h.length !== 8) return undefined
  const fill = tail === undefined ? [] : Array(8 - h.length - t.length).fill('0')
  const all = [...h, ...fill, ...t].map((x) => Number.parseInt(x, 16))
  return all.length === 8 && all.every((x) => x >= 0 && x <= 0xffff) ? all : undefined
}

export function isPublicAddress(address) {
  const family = isIP(address)
  if (family === 0) return false
  if (family === 4) return !list.check(address, 'ipv4') && address !== '255.255.255.255'
  const inner = embeddedV4(address)
  if (inner !== undefined) return isPublicAddress(inner)
  return !list.check(address, 'ipv6')
}

export function isLoopback(address) {
  return address === '::1' || address.startsWith('127.') || address === '::ffff:127.0.0.1'
}
