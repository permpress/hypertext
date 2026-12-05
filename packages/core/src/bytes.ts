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
