import type {
  Attribute,
  ElementOp,
  FrameRecord,
  NodeOp,
  ResourceRecord,
  SerializeContext,
  SerializedFrame,
  StateRecord,
  StylesheetRecord,
} from '../src/index.ts'
import { createTokenCounter, serializeFrame } from '../src/index.ts'

const TEST_PREFIX = 'tok'

export const POLICY_LITERAL =
  "default-src 'none'; img-src data:; media-src data:; font-src data:; style-src 'unsafe-inline' data:; frame-src 'self' data:; base-uri 'none'; form-action 'none'"

export const SCAFFOLD_HEAD = `<meta charset="utf-8"><meta http-equiv="content-security-policy" content="${POLICY_LITERAL}"><meta http-equiv="x-dns-prefetch-control" content="off">`

/** A page written as nested calls; `build` turns it into the flat operations of a record. */
export type Piece = string | PieceElement
export interface PieceElement {
  name: string
  attributes: Attribute[]
  children: Piece[]
  namespace: 'html' | 'svg' | 'math'
}

export function h(
  name: string,
  attributes: Record<string, string | { resource: string }> = {},
  ...children: Piece[]
): PieceElement {
  return {
    name,
    namespace: 'html',
    attributes: Object.entries(attributes).map(([attributeName, value]) => ({
      name: attributeName,
      value,
    })),
    children,
  }
}

export function build(root: PieceElement): NodeOp[] {
  const ops: NodeOp[] = []
  let nextId = 1
  function add(piece: Piece, parent: number): void {
    const id = nextId
    nextId += 1
    if (typeof piece === 'string') {
      ops.push({ op: 'text', id, parent, text: piece })
      return
    }
    const element: ElementOp = {
      op: 'element',
      id,
      parent,
      namespace: piece.namespace,
      name: piece.name,
      attributes: piece.attributes,
    }
    ops.push(element)
    for (const child of piece.children) add(child, id)
  }
  add(root, 0)
  return ops
}

export const frameRecord = (compatMode: 'standards' | 'quirks' = 'standards'): FrameRecord => ({
  kind: 'frame',
  frame: 0,
  url: 'https://example.test/',
  compatMode,
})

export function loadedResource(handle: string, mediaType?: string): ResourceRecord {
  const record: ResourceRecord = {
    kind: 'resource',
    handle,
    url: `https://example.test/${handle}`,
    status: 'loaded',
  }
  if (mediaType !== undefined) record.mediaType = mediaType
  return record
}

export function contextFor(...resources: ResourceRecord[]): SerializeContext {
  return {
    resources: new Map(resources.map((record) => [record.handle, record])),
    tokenPrefix: TEST_PREFIX,
    nextToken: createTokenCounter(),
  }
}

export function serializeRoot(
  root: PieceElement,
  context: SerializeContext = contextFor(),
  ignored: (StylesheetRecord | StateRecord)[] = [],
  compatMode: 'standards' | 'quirks' = 'standards',
): SerializedFrame {
  return serializeFrame(frameRecord(compatMode), build(root), context, ignored)
}

/** Serializes `<html><head>headChildren</head><body>bodyChildren</body></html>`. */
export function serializePage(
  bodyChildren: Piece[],
  options: {
    head?: Piece[]
    context?: SerializeContext
    ignored?: (StylesheetRecord | StateRecord)[]
  } = {},
): SerializedFrame {
  const page = h('html', {}, h('head', {}, ...(options.head ?? [])), h('body', {}, ...bodyChildren))
  return serializeRoot(page, options.context, options.ignored)
}

/** The written body, for tests that care about nothing else. */
export function bodyHtml(result: SerializedFrame): string {
  const start = result.html.indexOf('<body>')
  return result.html.slice(start + '<body>'.length, result.html.indexOf('</body>'))
}

export function lossCodes(result: SerializedFrame): string[] {
  return result.losses.map((loss) => loss.code)
}
