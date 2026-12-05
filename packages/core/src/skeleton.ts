import type { AbortGuard } from './abort.ts'
import { base64Chunks, encodeUtf8 } from './bytes.ts'
import { PackmeinError } from './errors.ts'
import { RECORD_LIMITS } from './limits.ts'
import type { ResourceHandle } from './records.ts'
import type { ResourceUse } from './serialize.ts'
import type { Sink, Spool } from './spool.ts'

/** Where one token stands in the skeleton. */
export interface TokenSite {
  use: ResourceUse
  /** Index of the token's first character. */
  at: number
}

function unsafe(message: string): never {
  throw new PackmeinError('UNSAFE_OUTPUT', message)
}

function countOccurrences(text: string, part: string, limit: number): number {
  let count = 0
  for (let at = text.indexOf(part); at !== -1 && count <= limit; at = text.indexOf(part, at + 1)) {
    count += 1
  }
  return count
}

/** What may follow a token: the closing quote of its attribute, which inside `srcdoc` is written as `&quot;`, or `&amp;quot;` one level deeper, and so on. */
const TOKEN_ENDING = /"|&(?:amp;)*quot;/y

function checkAnchor(html: string, { use, at }: TokenSite): void {
  const lead = `data:${use.mediaType};base64,`
  const standsAfterLead = at >= lead.length && html.startsWith(lead, at - lead.length)
  if (!standsAfterLead) unsafe(`the token of resource "${use.handle}" does not follow "${lead}"`)
  TOKEN_ENDING.lastIndex = at + use.token.length
  if (!TOKEN_ENDING.test(html)) {
    const after = html.slice(at + use.token.length, at + use.token.length + 8)
    unsafe(`the token of resource "${use.handle}" is followed by ${JSON.stringify(after)}`)
  }
}

function siteOf(html: string, use: ResourceUse): TokenSite {
  const at = html.indexOf(use.token)
  if (at === -1) unsafe(`the token of resource "${use.handle}" is missing from the skeleton`)
  if (html.indexOf(use.token, at + 1) !== -1) {
    unsafe(`the token of resource "${use.handle}" appears more than once`)
  }
  return { use, at }
}

/**
 * Proves that the skeleton holds exactly the tokens the serializer wrote, each once and each in
 * the one place it can be replaced: the prefix appears as often as there are uses, every token
 * appears once, follows `data:<its media type>;base64,` and is followed by a double quote or its escaped form.
 * A page cannot make up a token, because the prefix is a nonce, but text that a dropped element
 * split can join into one, and this is the check that refuses it. Returns the sites by position.
 */
export function checkTokens(
  html: string,
  tokenPrefix: string,
  uses: readonly ResourceUse[],
): TokenSite[] {
  const prefixCount = countOccurrences(html, tokenPrefix, uses.length)
  if (prefixCount !== uses.length) {
    unsafe(`the skeleton holds the token prefix ${prefixCount} times, for ${uses.length} uses`)
  }
  const sites = uses.map((use) => siteOf(html, use))
  for (const site of sites) checkAnchor(html, site)
  return sites.sort((first, second) => first.at - second.at)
}

export interface SkeletonOutput {
  sink: Sink
  spool: Spool
  /** Raw bytes of each resource that has a token, as counted when it arrived. */
  bytesOf: (handle: ResourceHandle) => number
  abort: AbortGuard
}

/** At most three bytes per UTF-16 code unit, so a slice this long stays within one chunk. */
const TEXT_UNITS_PER_WRITE = Math.floor(RECORD_LIMITS.chunkBytes / 3)
const HIGH_SURROGATE_START = 0xd800
const HIGH_SURROGATE_END = 0xdbff

/** Where the slice that starts at `start` ends: at most `TEXT_UNITS_PER_WRITE` units on, and never between the halves of a surrogate pair. */
function endOfSlice(text: string, start: number): number {
  const end = Math.min(text.length, start + TEXT_UNITS_PER_WRITE)
  if (end === text.length) return end
  const lastCode = text.charCodeAt(end - 1)
  const splitsPair = lastCode >= HIGH_SURROGATE_START && lastCode <= HIGH_SURROGATE_END
  return splitsPair ? end - 1 : end
}

async function writeText(output: SkeletonOutput, text: string): Promise<void> {
  for (let start = 0; start < text.length; ) {
    output.abort.check()
    const end = endOfSlice(text, start)
    await output.abort.race(output.sink.write(encodeUtf8(text.slice(start, end))))
    start = end
  }
}

/** The spool's chunks, each checked for size, and the total for the size the packer counted. */
async function* checkedChunks(
  output: SkeletonOutput,
  handle: ResourceHandle,
): AsyncIterable<Uint8Array> {
  let total = 0
  for await (const chunk of output.spool.read(handle)) {
    output.abort.check()
    if (!(chunk instanceof Uint8Array) || chunk.length > RECORD_LIMITS.chunkBytes) {
      unsafe(`the spool returned a bad chunk for resource "${handle}"`)
    }
    total += chunk.length
    yield chunk
  }
  const expected = output.bytesOf(handle)
  if (total !== expected)
    unsafe(`the spool returned ${total} bytes of resource "${handle}", not ${expected}`)
}

async function writeResource(output: SkeletonOutput, handle: ResourceHandle): Promise<void> {
  for await (const encoded of base64Chunks(checkedChunks(output, handle))) {
    output.abort.check()
    await output.abort.race(output.sink.write(encoded))
  }
}

/**
 * Writes the verified skeleton with each token replaced by the base64 of its resource, in pieces
 * of bounded size. Only base64 characters are inserted, and each token was found, once, in the
 * place `checkTokens` approved. If it stops partway, the sink holds an incomplete file.
 */
export async function writeSkeleton(
  output: SkeletonOutput,
  html: string,
  sites: readonly TokenSite[],
): Promise<void> {
  let cursor = 0
  for (const { use, at } of sites) {
    await writeText(output, html.slice(cursor, at))
    await writeResource(output, use.handle)
    cursor = at + use.token.length
  }
  await writeText(output, html.slice(cursor))
}
