// Generates a tiny font so no third-party font file enters the repository.
// Glyphs "A" and "B" are solid blocks twice as wide as the em, so both text
// width and a single sampled pixel prove that the font really rendered.
import { brotliCompressSync, deflateSync } from 'node:zlib'

const u16 = (...v) => { const b = Buffer.alloc(v.length * 2); v.forEach((x, i) => b.writeUInt16BE(x & 0xffff, i * 2)); return b }
const u32 = (...v) => { const b = Buffer.alloc(v.length * 4); v.forEach((x, i) => b.writeUInt32BE(x >>> 0, i * 4)); return b }
const pad = (b) => Buffer.concat([b, Buffer.alloc((4 - (b.length % 4)) % 4)])
const sum = (b) => { const p = pad(b); let s = 0; for (let i = 0; i < p.length; i += 4) s = (s + p.readUInt32BE(i)) >>> 0; return s }

function tables() {
  const rect = Buffer.concat([
    u16(1, 100, 0, 1900, 800), // one contour, bounding box
    u16(3, 0), // last point index, no instructions
    Buffer.from([1, 1, 1, 1]), // four on-curve points
    u16(100, 0, 1800, 0), // x deltas
    u16(0, 800, 0, -800), // y deltas
  ])
  const glyph = pad(rect)
  const glyf = Buffer.concat([glyph, glyph]) // gid 0 (.notdef) is empty
  const loca = u32(0, 0, glyph.length, glyph.length * 2)
  const head = Buffer.concat([u32(0x00010000, 0x00010000, 0, 0x5f0f3cf5), u16(3, 1000), u32(0, 0, 0, 0),
    u16(0, 0, 1900, 800, 0, 8, 2, 1, 0)])
  const hhea = Buffer.concat([u32(0x00010000), u16(800, -200, 0, 2000, 0, 100, 1900, 1, 0, 0, 0, 0, 0, 0, 0, 3)])
  const maxp = Buffer.concat([u32(0x00010000), u16(3, 4, 1, 0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0)])
  const hmtx = u16(500, 0, 2000, 100, 2000, 100)
  const os2 = Buffer.concat([u16(4, 2000, 400, 5, 0, 650, 600, 0, 75, 650, 600, 0, 350, 50, 250, 0),
    Buffer.alloc(10), u32(1, 0, 0, 0), Buffer.from('E1TS'), u16(0x40, 65, 66, 800, -200, 0, 800, 200),
    u32(1, 0), u16(500, 700, 0, 32, 0)])
  // format 4 cmap: segment A..B -> gid 1..2, plus the required terminator
  const sub = u16(4, 32, 0, 4, 4, 1, 0, 66, 0xffff, 0, 65, 0xffff, -64, 1, 0, 0)
  const cmap = Buffer.concat([u16(0, 1, 3, 1), u32(12), sub])
  const names = ['MIT test font', 'E1 Block', 'Regular', 'E1 Block 1', 'E1 Block', 'Version 1.0', 'E1Block-Regular']
  const strs = names.map((s) => Buffer.from(s, 'utf16le').swap16())
  let off = 0
  const recs = strs.map((s, id) => { const r = u16(3, 1, 0x409, id, s.length, off); off += s.length; return r })
  const name = Buffer.concat([u16(0, names.length, 6 + 12 * names.length), ...recs, ...strs])
  const post = Buffer.concat([u32(0x00030000, 0), u16(-100, 50), u32(0, 0, 0, 0, 0)])
  return Object.entries({ 'OS/2': os2, cmap, glyf, head, hhea, hmtx, loca, maxp, name, post })
}

function ttf() {
  const t = tables()
  let offset = 12 + 16 * t.length
  const dir = [], body = []
  for (const [tag, data] of t) {
    dir.push(Buffer.concat([Buffer.from(tag), u32(sum(data), offset, data.length)]))
    body.push(pad(data))
    offset += pad(data).length
  }
  const font = Buffer.concat([u32(0x00010000), u16(t.length, 128, 3, t.length * 16 - 128), ...dir, ...body])
  let at = 12 + 16 * t.length
  for (const [tag, data] of t) { if (tag === 'head') break; at += pad(data).length }
  font.writeUInt32BE((0xb1b0afba - sum(font)) >>> 0, at + 8)
  return font
}

function woff(sfnt) {
  const t = tables()
  let offset = 44 + 20 * t.length
  const dir = [], body = []
  t.forEach(([tag, data], i) => {
    const from = sfnt.readUInt32BE(12 + 16 * i + 8)
    const orig = sfnt.subarray(from, from + data.length)
    const z = deflateSync(orig)
    const out = z.length < orig.length ? z : orig
    dir.push(Buffer.concat([Buffer.from(tag), u32(offset, out.length, orig.length, sfnt.readUInt32BE(12 + 16 * i + 4))]))
    body.push(pad(out))
    offset += pad(out).length
  })
  return Buffer.concat([Buffer.from('wOFF'), u32(0x00010000, offset), u16(t.length, 0), u32(sfnt.length),
    u16(1, 0), u32(0, 0, 0, 0, 0), ...dir, ...body])
}

function woff2(sfnt) {
  const t = tables()
  const known = { 'OS/2': 6, cmap: 0, glyf: 10, head: 1, hhea: 2, hmtx: 3, loca: 11, maxp: 4, name: 5, post: 7 }
  const base128 = (n) => { const o = [n & 0x7f]; for (n >>>= 7; n; n >>>= 7) o.unshift(0x80 | (n & 0x7f)); return Buffer.from(o) }
  const dir = [], raw = []
  t.forEach(([tag, data], i) => {
    const from = sfnt.readUInt32BE(12 + 16 * i + 8)
    // glyf and loca use transform version 3, which means "stored untransformed"
    const flag = known[tag] | (tag === 'glyf' || tag === 'loca' ? 0xc0 : 0)
    dir.push(Buffer.concat([Buffer.from([flag]), base128(data.length)]))
    raw.push(sfnt.subarray(from, from + data.length))
  })
  const comp = brotliCompressSync(Buffer.concat(raw))
  const d = Buffer.concat(dir)
  const total = 48 + d.length + comp.length
  const padded = pad(Buffer.concat([d, comp]))
  return Buffer.concat([Buffer.from('wOF2'), u32(0x00010000, 48 + padded.length), u16(t.length, 0),
    u32(sfnt.length, comp.length), u16(1, 0), u32(0, 0, 0, 0, 0), padded])
}

export function fonts() {
  const s = ttf()
  const uri = (type, b) => `data:font/${type};base64,${b.toString('base64')}`
  return { ttf: uri('ttf', s), woff: uri('woff', woff(s)), woff2: uri('woff2', woff2(s)) }
}
