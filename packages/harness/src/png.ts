// Reads the pixels of a PNG that Chrome writes, without a library: 8-bit grey, grey with alpha, RGB
// or RGBA, not interlaced, which is every screenshot of `Page.captureScreenshot`.
import { inflateSync } from 'node:zlib'

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
const CHANNELS_OF_COLOR_TYPE: Record<number, number> = { 0: 1, 2: 3, 4: 2, 6: 4 }

export interface Pixels {
  width: number
  height: number
  /** Four bytes for each pixel, red, green, blue and alpha, row by row. */
  rgba: Uint8Array
}

/** The Paeth predictor of the PNG format: of left, above and above-left, the one nearest their sum. */
function paeth(left: number, above: number, aboveLeft: number): number {
  const estimate = left + above - aboveLeft
  const toLeft = Math.abs(estimate - left)
  const toAbove = Math.abs(estimate - above)
  const toAboveLeft = Math.abs(estimate - aboveLeft)
  if (toLeft <= toAbove && toLeft <= toAboveLeft) return left
  return toAbove <= toAboveLeft ? above : aboveLeft
}

/** Undoes the filter of one row, in place, given the unfiltered row above it. */
function unfilter(filter: number, row: Uint8Array, above: Uint8Array, bytesPerPixel: number): void {
  for (let at = 0; at < row.length; at += 1) {
    const left = at >= bytesPerPixel ? (row[at - bytesPerPixel] ?? 0) : 0
    const up = above[at] ?? 0
    const upLeft = at >= bytesPerPixel ? (above[at - bytesPerPixel] ?? 0) : 0
    row[at] = ((row[at] ?? 0) + predictedBy(filter, left, up, upLeft)) & 0xff
  }
}

/** What the filter of a row predicts for a byte, from its neighbours. */
function predictedBy(filter: number, left: number, up: number, upLeft: number): number {
  switch (filter) {
    case 0: // None
      return 0
    case 1: // Sub
      return left
    case 2: // Up
      return up
    case 3: // Average
      return (left + up) >> 1
    case 4: // Paeth
      return paeth(left, up, upLeft)
    default:
      throw new Error(`the PNG has the unknown filter ${filter}`)
  }
}

interface Header {
  width: number
  height: number
  /** The bytes of one pixel: 1 for grey, 2 for grey with alpha, 3 for RGB, 4 for RGBA. */
  channels: number
}

/** Reads the header chunk, refusing the forms that Chrome does not write for a screenshot. */
function readHeader(data: Buffer): Header {
  // Bytes 8 to 12 of the header chunk: bit depth, colour type, compression, filter and interlace.
  const depth = data[8]
  const channels = CHANNELS_OF_COLOR_TYPE[data[9] ?? -1]
  const interlace = data[12]
  if (depth !== 8 || channels === undefined || interlace !== 0)
    throw new Error('the PNG is not 8-bit, grey, RGB or RGBA, and not interlaced')
  return { width: data.readUInt32BE(0), height: data.readUInt32BE(4), channels }
}

/** The header and the compressed data of a PNG, each chunk being a length, a type, data and a CRC. */
function readChunks(bytes: Buffer): { header: Header; compressed: Buffer } {
  let header: Header | undefined
  const compressed: Buffer[] = []
  for (let at = 8; at + 8 <= bytes.length; at += 12 + bytes.readUInt32BE(at)) {
    const length = bytes.readUInt32BE(at)
    if (at + 12 + length > bytes.length) throw new Error('the PNG is cut short')
    const type = bytes.toString('latin1', at + 4, at + 8)
    const data = bytes.subarray(at + 8, at + 8 + length)
    if (type === 'IHDR') header = readHeader(data)
    if (type === 'IDAT') compressed.push(data)
  }
  if (!header) throw new Error('the PNG has no header')
  return { header, compressed: Buffer.concat(compressed) }
}

/** Writes the pixel at `from` of an unfiltered row as four bytes at `to`. */
function writeRgba(row: Uint8Array, from: number, channels: number, rgba: Uint8Array, to: number) {
  const grey = row[from] ?? 0
  const isGrey = channels <= 2
  const hasAlpha = channels === 2 || channels === 4
  rgba[to] = grey
  rgba[to + 1] = isGrey ? grey : (row[from + 1] ?? 0)
  rgba[to + 2] = isGrey ? grey : (row[from + 2] ?? 0)
  rgba[to + 3] = hasAlpha ? (row[from + channels - 1] ?? 255) : 255
}

/** The largest image decoded: a screenshot is far smaller, so more means the data is not one. */
const MAX_PIXELS = 64_000_000

/** Decodes a PNG. Throws for any form that Chrome does not write for a screenshot. */
export function decodePng(png: Uint8Array): Pixels {
  const bytes = Buffer.from(png)
  if (!bytes.subarray(0, 8).equals(SIGNATURE)) throw new Error('the data is not a PNG')
  const { header, compressed } = readChunks(bytes)
  const { width, height, channels } = header
  if (width * height > MAX_PIXELS) throw new Error('the PNG is larger than a screenshot can be')
  if (width === 0 || height === 0) throw new Error('the PNG is empty')
  const stride = width * channels
  // The header says how much data there is, so a stream that holds more is not a screenshot.
  const raw = inflateSync(compressed, { maxOutputLength: height * (stride + 1) })
  if (raw.length !== height * (stride + 1)) throw new Error('the PNG has the wrong amount of data')
  const rgba = new Uint8Array(width * height * 4)
  let above: Uint8Array = new Uint8Array(stride)
  for (let y = 0; y < height; y += 1) {
    const start = y * (stride + 1)
    const row = Uint8Array.from(raw.subarray(start + 1, start + 1 + stride))
    unfilter(raw[start] ?? 0, row, above, channels)
    for (let x = 0; x < width; x += 1)
      writeRgba(row, x * channels, channels, rgba, (y * width + x) * 4)
    above = row
  }
  return { width, height, rgba }
}
