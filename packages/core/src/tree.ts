/** One element as a correct HTML parser must read it. */
export interface TreeElement {
  namespace: 'html' | 'svg' | 'math'
  name: string
  /** In source order. */
  attributes: [name: string, value: string][]
  children: TreeNode[]
  /** Children of a `template`. */
  content?: TreeNode[]
  /** An iframe's `srcdoc`, parsed as its own document. */
  srcdoc?: TreeDocument
}

/** The serializer writes no comments; a parser may read some. */
export interface TreeComment {
  comment: string
}

export type TreeNode = TreeElement | string | TreeComment

export interface TreeDocument {
  doctypeName: string | null
  compatMode: 'standards' | 'quirks'
  /** Anything beside the root element; it must be empty. */
  extra: TreeNode[]
  root: TreeElement
}

export type VerifyFailure = 'encoding' | 'mismatch' | 'violation' | 'closed-shadow-root' | 'depth'

export type VerifyResult =
  | { ok: true }
  | { ok: false; reason: VerifyFailure; path: string; detail: string }

/**
 * Parses `bytes` and compares what it reads with the tree the serializer intended. A rejected
 * promise means the parse could not be trusted (a throw, a crash, a time limit): refuse, never release.
 */
export type Verifier = (bytes: Uint8Array, intended: TreeDocument) => Promise<VerifyResult>
