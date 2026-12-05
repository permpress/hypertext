/** Lone surrogates and NUL become U+FFFD, as a browser reads them. */
export function cleanText(text: string): string {
  return text.toWellFormed().replaceAll('\0', '\uFFFD')
}

const TEXT_ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '\r': '&#13;',
}
const ATTRIBUTE_ESCAPES: Record<string, string> = { ...TEXT_ESCAPES, '"': '&quot;' }

export function escapeText(text: string): string {
  return text.replace(/[&<>\r]/g, (character) => TEXT_ESCAPES[character] ?? character)
}

export function escapeAttribute(value: string): string {
  return value.replace(/[&"<>\r]/g, (character) => ATTRIBUTE_ESCAPES[character] ?? character)
}

/** What `escapeAttribute` would return, counted without building a string that may be too long. */
export function escapedAttributeLength(value: string): number {
  let length = value.length
  for (let index = 0; index < value.length; index += 1) {
    const escaped = ATTRIBUTE_ESCAPES[value.charAt(index)]
    if (escaped) length += escaped.length - 1
  }
  return length
}
