// The documents of a page as a snapshot holds them, with the box of each laid-out node. The reads of
// resources and of boxes both start here.
import { type SnapshotDocument, type SnapshotTree, STYLE_AT } from './open-offline.ts'

/** A snapshot's index of -1 stands for no string. */
export const NO_STRING = -1

/** What a laid-out node takes on the page, in pixels from the corner of its document. */
export interface Box {
  x: number
  y: number
  width: number
  height: number
  area: number
  /** The `font-family` value as written, which may name several families. */
  fontFamily: string
  /** The text of the box, for a box of text. */
  text: string
}

/** A document of the page, with the strings that its indexes point into. */
export interface PageDocument {
  document: SnapshotDocument
  stringAt: (index: number) => string
  /** The boxes by the index of their node; a node without a box has no entry. */
  boxes: Map<number, Box>
}

function boxesByNode({ layout }: SnapshotDocument, stringAt: (index: number) => string) {
  const boxes = new Map<number, Box>()
  for (const [box, node] of layout.nodeIndex.entries()) {
    const [x = 0, y = 0, width = 0, height = 0] = layout.bounds[box] ?? []
    boxes.set(node, {
      x,
      y,
      width,
      height,
      area: width * height,
      fontFamily: stringAt(layout.styles[box]?.[STYLE_AT.fontFamily] ?? NO_STRING),
      text: stringAt(layout.text[box] ?? NO_STRING),
    })
  }
  return boxes
}

/** Every document of the tree, those of frames in other processes included, in reading order. */
export function documentsOf({ snapshot, frames }: SnapshotTree): PageDocument[] {
  const stringAt = (index: number) => snapshot.strings[index] ?? ''
  return [
    ...snapshot.documents.map((document) => ({
      document,
      stringAt,
      boxes: boxesByNode(document, stringAt),
    })),
    ...[...frames.values()].flatMap(documentsOf),
  ]
}
