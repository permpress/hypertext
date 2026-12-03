// Draws the fixture images and font by code, so the repository holds no third-party asset.
// `pnpm --filter @packmein/harness assets` rewrites the committed files.
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { crc32 } from 'node:zlib'
import { FIXTURES_ROOT } from './manifest.ts'

type Colour = [number, number, number]

const BLUE: Colour = [31, 78, 160]
const SAND: Colour = [233, 196, 106]

function u16(...values: number[]): Buffer {
  const bytes = Buffer.alloc(values.length * 2)
  for (const [index, value] of values.entries()) bytes.writeUInt16BE(value & 0xffff, index * 2)
  return bytes
}

function u32(...values: number[]): Buffer {
  const bytes = Buffer.alloc(values.length * 4)
  for (const [index, value] of values.entries()) bytes.writeUInt32BE(value >>> 0, index * 4)
  return bytes
}

function chunk(type: string, data: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data])
  return Buffer.concat([u32(data.length), body, u32(crc32(body))])
}

// One uncompressed deflate block: compressors may differ between runtimes, these bytes may not.
function store(data: Buffer): Buffer {
  let low = 1
  let high = 0
  for (const byte of data) {
    low = (low + byte) % 65521
    high = (high + low) % 65521
  }
  const length = Buffer.alloc(4)
  length.writeUInt16LE(data.length, 0)
  length.writeUInt16LE(~data.length & 0xffff, 2)
  return Buffer.concat([Buffer.from([0x78, 0x01, 0x01]), length, data, u16(high, low)])
}

function png(width: number, height: number, colour: (x: number, y: number) => Colour): Buffer {
  const rows = Array.from({ length: height }, (_, y) =>
    Buffer.from([0, ...Array.from({ length: width }, (_, x) => colour(x, y)).flat()]),
  )
  return Buffer.concat([
    Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'),
    chunk('IHDR', Buffer.concat([u32(width, height), Buffer.from([8, 2, 0, 0, 0])])),
    chunk('IDAT', store(Buffer.concat(rows))),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

// A TrueType outline of one rectangle: one contour of four on-curve points.
function box(bottom: number, top: number): Buffer {
  return Buffer.concat([
    u16(1, 100, bottom, 700, top, 3, 0),
    Buffer.from([1, 1, 1, 1]),
    u16(100, 0, 600, 0),
    u16(bottom, top - bottom, 0, bottom - top),
  ])
}

function names(values: [id: number, text: string][]): Buffer {
  const texts = values.map(([, text]) => Buffer.from(text, 'utf16le').swap16())
  let offset = 0
  const records = values.map(([id], index) => {
    const length = (texts[index] as Buffer).length
    const record = u16(3, 1, 0x409, id, length, offset)
    offset += length
    return record
  })
  return Buffer.concat([u16(0, values.length, 6 + values.length * 12), ...records, ...texts])
}

function fontTables(): [tag: string, data: Buffer][] {
  // The letters A, B and C are a full, a lower and an upper box, unlike any fallback font.
  const glyphs = [Buffer.alloc(0), box(0, 700), box(0, 350), box(350, 700)]
  const offsets = [0]
  for (const glyph of glyphs) offsets.push((offsets.at(-1) as number) + glyph.length)
  const os2 = Buffer.concat([
    u16(4, 800, 400, 5, 0),
    u16(650, 600, 0, 75, 650, 600, 0, 350, 50, 300),
    Buffer.alloc(28),
    Buffer.from('NONE', 'latin1'),
    u16(0x40, 65, 67, 800, -200, 0, 800, 200),
    u32(1, 0),
    u16(500, 700, 0, 32, 0),
  ])
  const head = Buffer.concat([
    u32(0x10000, 0x10000, 0, 0x5f0f3cf5),
    u16(3, 1000),
    Buffer.alloc(16),
    u16(100, 0, 700, 700, 0, 8, 2, 1, 0),
  ])
  // One segment for A to C, then the closing segment the format requires.
  const cmap = Buffer.concat([
    u16(0, 1, 3, 1),
    u32(12),
    u16(4, 32, 0, 4, 4, 1, 0, 67, 0xffff, 0, 65, 0xffff, -64, 1, 0, 0),
  ])
  // In tag order, which the table directory requires.
  return [
    ['OS/2', os2],
    ['cmap', cmap],
    ['glyf', Buffer.concat(glyphs)],
    ['head', head],
    [
      'hhea',
      Buffer.concat([
        u32(0x10000),
        u16(800, -200, 0, 800, 100, 100, 700, 1, 0, 0, 0, 0, 0, 0, 0, 4),
      ]),
    ],
    ['hmtx', u16(800, 0, 800, 100, 800, 100, 800, 100)],
    ['loca', u32(...offsets)],
    ['maxp', Buffer.concat([u32(0x10000), u16(4, 4, 1, 0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0)])],
    [
      'name',
      names([
        [1, 'Packmein Boxes'],
        [2, 'Regular'],
        [4, 'Packmein Boxes Regular'],
        [6, 'PackmeinBoxes-Regular'],
      ]),
    ],
    ['post', Buffer.concat([u32(0x30000, 0), u16(-100, 50), u32(0, 0, 0, 0, 0)])],
  ]
}

const pad = (data: Buffer): Buffer =>
  Buffer.concat([data, Buffer.alloc((4 - (data.length % 4)) % 4)])

function checksum(data: Buffer): number {
  let sum = 0
  for (let at = 0; at < data.length; at += 4) sum = (sum + data.readUInt32BE(at)) >>> 0
  return sum
}

function font(): Buffer {
  const tables = fontTables()
  let offset = 12 + tables.length * 16
  let headAt = 0
  const directory = tables.map(([tag, data]) => {
    const entry = [Buffer.from(tag, 'latin1'), u32(checksum(pad(data)), offset, data.length)]
    if (tag === 'head') headAt = offset
    offset += pad(data).length
    return Buffer.concat(entry)
  })
  const file = Buffer.concat([
    u32(0x10000),
    u16(tables.length, 128, 3, tables.length * 16 - 128),
    ...directory,
    ...tables.map(([, data]) => pad(data)),
  ])
  file.writeUInt32BE((0xb1b0afba - checksum(file)) >>> 0, headAt + 8)
  return file
}

/** Every generated file, by its path under the fixtures folder. */
export function fixtureAssets(): Record<string, Buffer> {
  return {
    'font/boxes.ttf': font(),
    'image/quarters.png': png(40, 40, (x, y) => (x < 20 === y < 20 ? BLUE : SAND)),
    'image/stripes.png': png(60, 20, (x) => (x % 20 < 10 ? SAND : BLUE)),
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url))
  for (const [path, bytes] of Object.entries(fixtureAssets()))
    await writeFile(join(FIXTURES_ROOT, path), bytes)
