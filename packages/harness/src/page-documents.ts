// The documents of a page as a snapshot holds them, with the box of each laid-out node. The reads of
// resources and of boxes both start here.
import {
  type Snapshot,
  type SnapshotDocument,
  type SnapshotTree,
  STYLE_AT,
} from './open-offline.ts'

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
  visibility: string
  opacity: string
  contentVisibility: string
}

/** A document of the page, with the strings that its indexes point into. */
export interface PageDocument {
  document: SnapshotDocument
  stringAt: (index: number) => string
  /** The boxes by the index of their node; a node without a box has no entry. */
  boxes: Map<number, Box>
  /**
   * Whether the node shows: it has a box, its `visibility` is visible, and no box around it has an
   * `opacity` of zero or a `content-visibility` of hidden. The last matters because a closed
   * `details` and an element with `hidden="until-found"` keep their boxes.
   */
  isShown: (node: number) => boolean
}

function boxesByNode({ layout }: SnapshotDocument, stringAt: (index: number) => string) {
  const boxes = new Map<number, Box>()
  for (const [layoutIndex, node] of layout.nodeIndex.entries()) {
    const [x = 0, y = 0, width = 0, height = 0] = layout.bounds[layoutIndex] ?? []
    const styleAt = (style: number) => stringAt(layout.styles[layoutIndex]?.[style] ?? NO_STRING)
    boxes.set(node, {
      x,
      y,
      width,
      height,
      area: width * height,
      fontFamily: styleAt(STYLE_AT.fontFamily),
      text: stringAt(layout.text[layoutIndex] ?? NO_STRING),
      visibility: styleAt(STYLE_AT.visibility),
      opacity: styleAt(STYLE_AT.opacity),
      contentVisibility: styleAt(STYLE_AT.contentVisibility),
    })
  }
  return boxes
}

const hidesContent = ({ opacity, contentVisibility }: Box): boolean =>
  opacity === '0' || contentVisibility === 'hidden'

function shownNodes({ nodes }: SnapshotDocument, boxes: Map<number, Box>) {
  const hasHidingAround = (node: number): boolean => {
    for (let at = nodes.parentIndex[node] ?? -1; at >= 0; at = nodes.parentIndex[at] ?? -1) {
      const box = boxes.get(at)
      if (box && hidesContent(box)) return true
    }
    return false
  }
  return (node: number): boolean => {
    const box = boxes.get(node)
    return box?.visibility === 'visible' && !hidesContent(box) && !hasHidingAround(node)
  }
}

/** The documents of one snapshot: the page and the frames that share its process. */
export function snapshotDocuments(snapshot: Snapshot): PageDocument[] {
  const stringAt = (index: number) => snapshot.strings[index] ?? ''
  return snapshot.documents.map((document) => {
    const boxes = boxesByNode(document, stringAt)
    return { document, stringAt, boxes, isShown: shownNodes(document, boxes) }
  })
}

/** Every document of the tree, those of frames in other processes included, in reading order. */
export function documentsOf({ snapshot, frames }: SnapshotTree): PageDocument[] {
  return [...snapshotDocuments(snapshot), ...[...frames.values()].flatMap(documentsOf)]
}
