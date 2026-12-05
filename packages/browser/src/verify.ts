import {
  matchTrees,
  type TreeDocument,
  type TreeElement,
  type Verifier,
  type VerifyResult,
} from '@packmein/core'
import { parseTree } from './parse-tree.ts'

/** Throws a `TypeError` on bytes that are not UTF-8. A byte order mark stays in the text, where the parse then reads it as stray text. */
export function decodeUtf8Strict(bytes: Uint8Array): string {
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
}

/** How many levels of `srcdoc` the deepest frame below `element` sits below the document that holds it. */
function srcdocDepth(element: TreeElement): number {
  let deepest = element.srcdoc ? 1 + srcdocDepth(element.srcdoc.root) : 0
  for (const node of [...element.children, ...(element.content ?? [])]) {
    if (typeof node !== 'string' && !('comment' in node))
      deepest = Math.max(deepest, srcdocDepth(node))
  }
  return deepest
}

/**
 * The start the serializer writes: the doctype, `html` with at most `lang` and `dir`, and the
 * charset declaration first in `head`. A parser drops some bytes without changing the tree, such
 * as a duplicate attribute, and a file load that finds no charset in its first 1,024 bytes
 * guesses one, so the tree match alone cannot vouch for this part.
 */
const CHARSET_FIRST = /^<!doctype html><html(?: [^>]*)?><head><meta charset="utf-8">/
/** A file load looks for the charset in this many bytes. */
const CHARSET_WINDOW_BYTES = 1024

function charsetIsFirst(text: string): boolean {
  const start = CHARSET_FIRST.exec(text)
  // The start is ASCII, so its length in code units is its length in bytes.
  return start !== null && start[0].length <= CHARSET_WINDOW_BYTES
}

/**
 * A verifier that decodes the bytes as UTF-8, parses the text with `parse`, and judges the result
 * with `matchTrees`. `parse` may run elsewhere, such as in Chrome.
 *
 * It returns an `encoding` failure for bytes that are not UTF-8, and a `mismatch` for bytes that do
 * not start with the charset declaration. Otherwise `parse` reads as many `srcdoc` levels as the
 * intended tree holds, so that anything deeper in the bytes is a `depth` failure, and the verdict
 * is `matchTrees`'s. A throw from `parse` or from the judge rejects the promise: refuse, because
 * this never releases on a parse it cannot trust.
 */
export function verifyWith(
  parse: (text: string, depthLimit: number) => TreeDocument | Promise<TreeDocument>,
): Verifier {
  return async (bytes, intended) => {
    let text: string
    try {
      text = decodeUtf8Strict(bytes)
    } catch (cause) {
      return { ok: false, reason: 'encoding', path: '#document', detail: `not UTF-8: ${cause}` }
    }
    if (!charsetIsFirst(text)) {
      const detail = 'the charset declaration is not first in head, within the first 1,024 bytes'
      return { ok: false, reason: 'mismatch', path: '#document', detail }
    }
    return matchTrees(intended, await parse(text, srcdocDepth(intended.root)))
  }
}

/** The verifier for a web page: the browser's own parser reads the bytes. It needs `DOMParser`. */
export function verifyBytes(bytes: Uint8Array, intended: TreeDocument): Promise<VerifyResult> {
  return verifyWith(parseTree)(bytes, intended)
}
