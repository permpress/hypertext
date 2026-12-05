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
 * A verifier that decodes the bytes as UTF-8, parses the text with `parse`, then judges the
 * result with `matchTrees`. `parse` may run elsewhere, such as in Chrome. It reads as many `srcdoc`
 * levels as the intended tree holds, so that anything deeper in the bytes is a `depth` failure. A
 * throw from `parse` or from the judge is a refusal: this never releases on a parse it cannot trust.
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
    return matchTrees(intended, await parse(text, srcdocDepth(intended.root)))
  }
}

/** The verifier for a web page: the browser's own parser reads the bytes. It needs `DOMParser`. */
export function verifyBytes(bytes: Uint8Array, intended: TreeDocument): Promise<VerifyResult> {
  return verifyWith(parseTree)(bytes, intended)
}
