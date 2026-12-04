// B9c as written: serialize with tokens, check the skeleton against its uses, verify the skeleton,
// then write it with each token replaced by the base64 of the resource's spooled chunks.
import { serializePage } from './serialize.mjs'

/** Encodes chunks as they arrive; carries 0 to 2 bytes between chunks. */
export async function* base64Chunks(chunks) {
  let carry = Buffer.alloc(0)
  for await (const chunk of chunks) {
    const whole = Buffer.concat([carry, chunk])
    const usable = whole.length - (whole.length % 3)
    carry = whole.subarray(usable)
    if (usable > 0) yield Buffer.from(whole.subarray(0, usable).toString('base64'), 'latin1')
  }
  if (carry.length > 0) yield Buffer.from(carry.toString('base64'), 'latin1')
}

export function memorySpool() {
  const stored = new Map()
  return {
    async write(handle, index, data) {
      if (!stored.has(handle)) stored.set(handle, [])
      stored.get(handle)[index] = data
    },
    async *read(handle) {
      for (const chunk of stored.get(handle) ?? []) yield chunk
    },
    async discard(handle) {
      stored.delete(handle)
    },
    async release() {
      stored.clear()
    },
  }
}

export class UnsafeOutput extends Error {
  constructor(stage, message) {
    super(message)
    this.stage = stage
  }
}

/** Step 4: each token exactly once, and no other occurrence of the prefix. */
export function checkSkeletonAgainstUses(skeleton, uses, tokenPrefix) {
  for (const use of uses) {
    const first = skeleton.indexOf(use.token)
    if (first < 0) throw new UnsafeOutput('step4', `token ${use.token} was lost`)
    if (skeleton.indexOf(use.token, first + 1) >= 0) throw new UnsafeOutput('step4', `token ${use.token} occurs twice`)
  }
  let prefixes = 0
  for (let at = skeleton.indexOf(tokenPrefix); at >= 0; at = skeleton.indexOf(tokenPrefix, at + 1)) prefixes++
  if (prefixes !== uses.length) throw new UnsafeOutput('step4', `${prefixes} occurrences of the prefix for ${uses.length} uses`)
}

/** Proposed hardening: each token sits in `data:<its type>;base64,<token>` and is followed by a quote. */
export function checkAnchored(skeleton, uses) {
  for (const use of uses) {
    const at = skeleton.indexOf(use.token)
    const before = `data:${use.mediaType};base64,`
    if (skeleton.slice(at - before.length, at) !== before) throw new UnsafeOutput('anchor', `token ${use.token} is not behind ${before}`)
    const after = skeleton[at + use.token.length]
    if (after !== '"' && after !== '&') throw new UnsafeOutput('anchor', `token ${use.token} is followed by ${JSON.stringify(after)}`)
  }
}

/**
 * Step 6. Splits the skeleton at the tokens and writes pieces and base64 to `sink`.
 * Finds tokens by the prefix, then reads the 8 characters after it, as the real replacer would.
 */
export async function writeWithTokensReplaced(skeleton, uses, tokenPrefix, spool, sink, lenient = false) {
  const byToken = new Map(uses.map((u) => [u.token, u]))
  let position = 0
  for (let at = skeleton.indexOf(tokenPrefix); at >= 0; at = skeleton.indexOf(tokenPrefix, position)) {
    const token = skeleton.slice(at, at + tokenPrefix.length + 8)
    const use = byToken.get(token)
    if (!use && !lenient) throw new UnsafeOutput('replace', `unknown token ${token}`)
    if (!use) {
      // lenient mode, for calibration only: keep unknown tokens as text and go on
      await sink(Buffer.from(skeleton.slice(position, at + tokenPrefix.length), 'utf8'))
      position = at + tokenPrefix.length
      continue
    }
    await sink(Buffer.from(skeleton.slice(position, at), 'utf8'))
    for await (const piece of base64Chunks(spool.read(use.handle))) await sink(piece)
    position = at + token.length
  }
  await sink(Buffer.from(skeleton.slice(position), 'utf8'))
}

/**
 * options: verify(bytes, tree) -> result; resources: Map handle -> {mediaType,status,bytes};
 * hardened: add the anchored check; skipVerify: stub that says ok; tamper(skeleton, uses) -> skeleton.
 */
export async function pack(doc, resources, { verify, hardened = false, skipVerify = false, tamper, prefixMode = 'b9a', frameDepth = 8, chunkSize = 262144, lenient = false, relaxed, strict = false, allowStyle = false } = {}) {
  const spool = memorySpool()
  try {
    for (const [handle, record] of resources) {
      const bytes = record.bytes
      let index = 0
      for (let at = 0; at < bytes.length || index === 0; at += chunkSize) await spool.write(handle, index++, bytes.subarray(at, at + chunkSize))
    }
    const page = serializePage(doc, resources, { prefixMode, frameDepth, relaxed })
    let skeleton = page.html
    if (tamper) skeleton = tamper(skeleton, page.uses, page)
    const tokenPrefix = page.tokenPrefix
    const result = { skeleton, serialized: page.html, tree: page.tree, uses: page.uses, losses: page.losses, tokenPrefix }
    try {
      if (!lenient) checkSkeletonAgainstUses(skeleton, page.uses, tokenPrefix)
      if (hardened && !lenient) checkAnchored(skeleton, page.uses)
    } catch (error) {
      return { ...result, released: false, stage: error.stage, reason: error.message }
    }
    const bytes = new TextEncoder().encode(skeleton)
    const verdict = skipVerify ? { ok: true } : await verify(bytes, page.tree, { strict, allowStyle })
    if (!verdict.ok) return { ...result, released: false, stage: 'verify', reason: `${verdict.reason} ${verdict.path} ${verdict.detail}` }
    const parts = []
    try {
      await writeWithTokensReplaced(skeleton, page.uses, tokenPrefix, spool, async (b) => void parts.push(b), lenient)
    } catch (error) {
      return { ...result, released: false, stage: error.stage ?? 'replace', reason: error.message }
    }
    return { ...result, released: true, final: Buffer.concat(parts) }
  } finally {
    await spool.release()
  }
}
