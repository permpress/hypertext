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
    const predicted = [0, left, up, (left + up) >> 1, paeth(left, up, upLeft)][filter]
    if (predicted === undefined) throw new Error(`the PNG has the unknown filter ${filter}`)
    row[at] = ((row[at] ?? 0) + predicted) & 0xff
  }
}

/** Decodes a PNG. Throws for any form that Chrome does not write for a screenshot. */
export function decodePng(png: Uint8Array): Pixels {
  const bytes = Buffer.from(png)
  if (!bytes.subarray(0, 8).equals(SIGNATURE)) throw new Error('the data is not a PNG')
  let header: { width: number; height: number; channels: number } | undefined
  const compressed: Buffer[] = []
  for (let at = 8; at + 8 <= bytes.length; ) {
    const length = bytes.readUInt32BE(at)
    const type = bytes.toString('latin1', at + 4, at + 8)
    const data = bytes.subarray(at + 8, at + 8 + length)
    if (type === 'IHDR') {
      const [depth, colorType, , , interlace] = [data[8], data[9], data[10], data[11], data[12]]
      const channels = CHANNELS_OF_COLOR_TYPE[colorType ?? -1]
      if (depth !== 8 || channels === undefined || interlace !== 0)
        throw new Error('the PNG is not 8-bit, grey, RGB or RGBA, and not interlaced')
      header = { width: data.readUInt32BE(0), height: data.readUInt32BE(4), channels }
    } else if (type === 'IDAT') compressed.push(data)
    at += 12 + length
  }
  if (!header) throw new Error('the PNG has no header')
  const { width, height, channels } = header
  const raw = inflateSync(Buffer.concat(compressed))
  const stride = width * channels
  if (raw.length !== height * (stride + 1)) throw new Error('the PNG has the wrong amount of data')
  const rgba = new Uint8Array(width * height * 4)
  let above: Uint8Array = new Uint8Array(stride)
  for (let y = 0; y < height; y += 1) {
    const start = y * (stride + 1)
    const row = Uint8Array.from(raw.subarray(start + 1, start + 1 + stride))
    unfilter(raw[start] ?? 0, row, above, channels)
    for (let x = 0; x < width; x += 1) {
      const from = x * channels
      const to = (y * width + x) * 4
      const first = row[from] ?? 0
      const isGrey = channels <= 2
      rgba[to] = first
      rgba[to + 1] = isGrey ? first : (row[from + 1] ?? 0)
      rgba[to + 2] = isGrey ? first : (row[from + 2] ?? 0)
      const alpha = channels === 4 ? row[from + 3] : channels === 2 ? row[from + 1] : 255
      rgba[to + 3] = alpha ?? 255
    }
    above = row
  }
  return { width, height, rgba }
}
