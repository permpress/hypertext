const REPLACEMENT_CHARACTER = 0xfffd

function utf8Length(codePoint: number): number {
  if (codePoint < 0x80) return 1
  if (codePoint < 0x800) return 2
  return codePoint < 0x10000 ? 3 : 4
}

/** Core has no `TextEncoder`. A lone surrogate becomes U+FFFD, as the encoder of a browser does. */
export function encodeUtf8(text: string): Uint8Array {
  const wellFormed = text.toWellFormed()
  let length = 0
  for (const character of wellFormed) length += utf8Length(character.codePointAt(0) ?? 0)

  const bytes = new Uint8Array(length)
  let at = 0
  for (const character of wellFormed) {
    const codePoint = character.codePointAt(0) ?? REPLACEMENT_CHARACTER
    const size = utf8Length(codePoint)
    if (size === 1) {
      bytes[at] = codePoint
    } else {
      // The first byte holds the length marker and the top bits; each later byte holds six bits.
      const leadMarkers = [0, 0, 0xc0, 0xe0, 0xf0]
      bytes[at] = (leadMarkers[size] ?? 0) | (codePoint >> (6 * (size - 1)))
      for (let index = 1; index < size; index += 1) {
        bytes[at + index] = 0x80 | ((codePoint >> (6 * (size - 1 - index))) & 0x3f)
      }
    }
    at += size
  }
  return bytes
}

const BASE64_ALPHABET = Uint8Array.from(
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/',
  (character) => character.charCodeAt(0),
)
const BASE64_PADDING = '='.charCodeAt(0)
const SIX_BITS = 0x3f

// `?? 0` below only satisfies the checker for indexed access; every index is in range.

/** Appends a fresh `chunk` to the bytes left over from the last one. */
function joined(carry: Uint8Array, chunk: Uint8Array): Uint8Array {
  const bytes = new Uint8Array(carry.length + chunk.length)
  bytes.set(carry)
  bytes.set(chunk, carry.length)
  return bytes
}

/** Encodes the first `length` bytes, a multiple of 3, as ASCII base64 without padding. */
function encodeWholeGroups(bytes: Uint8Array, length: number): Uint8Array {
  const encoded = new Uint8Array((length / 3) * 4)
  let at = 0
  for (let index = 0; index < length; index += 3) {
    const group =
      ((bytes[index] ?? 0) << 16) | ((bytes[index + 1] ?? 0) << 8) | (bytes[index + 2] ?? 0)
    for (const shift of [18, 12, 6, 0]) {
      encoded[at] = BASE64_ALPHABET[(group >> shift) & SIX_BITS] ?? 0
      at += 1
    }
  }
  return encoded
}

/** The last one or two bytes, as padded base64. */
function encodeRemainder(rest: Uint8Array): Uint8Array {
  const first = rest[0] ?? 0
  const second = rest[1] ?? 0
  const group = (first << 16) | (second << 8)
  const characters = rest.length + 1
  const encoded = new Uint8Array(4).fill(BASE64_PADDING)
  for (let index = 0; index < characters; index += 1) {
    encoded[index] = BASE64_ALPHABET[(group >> (18 - 6 * index)) & SIX_BITS] ?? 0
  }
  return encoded
}

/**
 * Encodes chunks to standard base64 (ASCII bytes, `=` padded) as they arrive, so the whole
 * resource is never in memory. Between chunks it carries the 0 to 2 bytes that do not fill a
 * group of three, and pads at the end.
 */
export async function* base64Chunks(chunks: AsyncIterable<Uint8Array>): AsyncIterable<Uint8Array> {
  let carry = new Uint8Array(0)
  for await (const chunk of chunks) {
    const bytes = joined(carry, chunk)
    const wholeLength = bytes.length - (bytes.length % 3)
    carry = bytes.slice(wholeLength)
    if (wholeLength > 0) yield encodeWholeGroups(bytes, wholeLength)
  }
  if (carry.length > 0) yield encodeRemainder(carry)
}
