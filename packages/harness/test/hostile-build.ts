// Builds the records of a hostile page from nested pieces, so each case reads as the page it
// describes. A piece is what a route would have captured; the packer receives only records.
import {
  type Attribute,
  type AttributeValue,
  type CaptureItem,
  type ElementOp,
  type NodeOp,
  RECORD_LIMITS,
  type ResourceRecord,
} from '@packmein/core'

export interface Piece {
  namespace: ElementOp['namespace']
  name: string
  attributes: Attribute[]
  children: (Piece | string)[]
  /** A shadow root on this element, and what it holds. */
  shadow?: { mode: 'open' | 'closed'; children: (Piece | string)[] }
  /** The document that an `iframe` shows, captured as another frame. */
  frame?: Piece
}

export type AttributeList = Record<string, AttributeValue> | Attribute[]

function toAttributes(list: AttributeList): Attribute[] {
  if (Array.isArray(list)) return list
  return Object.entries(list).map(([name, value]) => ({ name, value }))
}

/** An element in the HTML namespace. */
export function el(
  name: string,
  attributes: AttributeList = {},
  ...children: (Piece | string)[]
): Piece {
  return { namespace: 'html', name, attributes: toAttributes(attributes), children }
}

/** An element in the SVG or MathML namespace, as a script can build it. */
export function foreign(
  namespace: 'svg' | 'math',
  name: string,
  attributes: AttributeList = {},
  ...children: (Piece | string)[]
): Piece {
  return { namespace, name, attributes: toAttributes(attributes), children }
}

/** An `iframe` that shows `page`, with the page's own frame record. */
export function frameOf(page: Piece, attributes: AttributeList = {}): Piece {
  return { ...el('iframe', attributes), frame: page }
}

export function withShadow(
  host: Piece,
  mode: 'open' | 'closed',
  ...children: (Piece | string)[]
): Piece {
  return { ...host, shadow: { mode, children } }
}

/** `<html><head>…</head><body>…</body></html>`, the shape that a route captures. */
export function documentOf(body: (Piece | string)[], head: (Piece | string)[] = []): Piece {
  return el('html', {}, el('head', {}, ...head), el('body', {}, ...body))
}

/** Numbers the nodes of one page in document order and lists them as the operations of one frame. */
class FrameWriter {
  readonly ops: NodeOp[] = []

  private readonly frameIdOf: (page: Piece) => number

  constructor(frameIdOf: (page: Piece) => number) {
    this.frameIdOf = frameIdOf
  }

  write(piece: Piece | string, parent: number): void {
    const id = this.ops.length + 1
    if (typeof piece === 'string') {
      this.ops.push({ op: 'text', id, parent, text: piece })
      return
    }
    const { namespace, name, attributes } = piece
    const element: ElementOp = { op: 'element', id, parent, namespace, name, attributes }
    if (piece.frame) element.childFrame = this.frameIdOf(piece.frame)
    this.ops.push(element)
    if (piece.shadow) this.writeShadow(id, piece.shadow)
    for (const child of piece.children) this.write(child, id)
  }

  private writeShadow(host: number, shadow: NonNullable<Piece['shadow']>): void {
    const id = this.ops.length + 1
    this.ops.push({ op: 'shadow', id, host, mode: shadow.mode })
    for (const child of shadow.children) this.write(child, id)
  }
}

function operationsOf(root: Piece, frameIdOf: (page: Piece) => number): NodeOp[] {
  const writer = new FrameWriter(frameIdOf)
  writer.write(root, 0)
  return writer.ops
}

/** Every page of the tree, the top one first, with the number of its frame. */
function framesOf(top: Piece): Map<Piece, number> {
  const numbers = new Map<Piece, number>()
  const visit = (page: Piece): void => {
    numbers.set(page, numbers.size)
    const walk = (piece: Piece | string): void => {
      if (typeof piece === 'string') return
      if (piece.frame) visit(piece.frame)
      for (const child of [...piece.children, ...(piece.shadow?.children ?? [])]) walk(child)
    }
    walk(page)
  }
  visit(top)
  return numbers
}

/**
 * The items of a capture of `top`: one frame record and its operations per frame, then whatever
 * resource items the caller adds.
 */
export function records(top: Piece, ...resources: CaptureItem[]): CaptureItem[] {
  const numbers = framesOf(top)
  const frameIdOf = (page: Piece): number => {
    const frame = numbers.get(page)
    if (frame === undefined) throw new Error('a frame of the page was not numbered')
    return frame
  }
  const items: CaptureItem[] = []
  for (const [page, frame] of numbers) {
    items.push({ kind: 'frame', frame, url: 'https://example.test/', compatMode: 'standards' })
    const ops = operationsOf(page, frameIdOf)
    for (let start = 0; start < ops.length; start += RECORD_LIMITS.opsPerBatch) {
      items.push({ kind: 'nodes', frame, ops: ops.slice(start, start + RECORD_LIMITS.opsPerBatch) })
    }
  }
  return [...items, ...resources]
}

/** A loaded resource and its one chunk. */
export function resourceItems(
  handle: string,
  mediaType: string,
  data: Uint8Array,
  status: ResourceRecord['status'] = 'loaded',
): CaptureItem[] {
  return [
    { kind: 'resource', handle, url: `https://example.test/${handle}`, status, mediaType },
    { kind: 'chunk', handle, index: 0, data, last: true },
  ]
}
