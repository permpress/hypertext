// Where the boxes of a page are, read from a live page and from a saved file, as the reference that
// a saved file's layout is scored against.
import { stat } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { type LiveOptions, openLivePage } from './open-live.ts'
import { type SnapshotTree, STYLE_AT, TEXT_NODE, watchIsolated } from './open-offline.ts'
import { documentsOf, NO_STRING } from './page-documents.ts'

const ELEMENT_NODE = 1

/** A box that a page shows: what it is, which of its kind it is, and where it stands. */
export interface PageBox {
  /** The tag of an element, or the collapsed text of a box of text. */
  kind: string
  x: number
  y: number
  width: number
  height: number
}

const collapse = (text: string): string => text.replace(/\s+/g, ' ').trim()

/**
 * The boxes with an area that the page shows, in the order of the snapshot, those of frames
 * included. A box is shown when its `visibility` is visible; one that nothing is drawn in, such as
 * a box without width or height, is left out.
 */
export function boxesOf(tree: SnapshotTree): PageBox[] {
  const boxes: PageBox[] = []
  for (const { document, stringAt, boxes: boxesByNode } of documentsOf(tree)) {
    const { nodes, layout } = document
    for (const [box, node] of layout.nodeIndex.entries()) {
      const at = boxesByNode.get(node)
      const visibility = stringAt(layout.styles[box]?.[STYLE_AT.visibility] ?? NO_STRING)
      if (!at || at.area <= 0 || visibility !== 'visible') continue
      const type = nodes.nodeType[node]
      const kind =
        type === TEXT_NODE
          ? collapse(at.text)
          : type === ELEMENT_NODE
            ? stringAt(nodes.nodeName[node] ?? NO_STRING)
            : ''
      if (kind !== '') boxes.push({ kind, x: at.x, y: at.y, width: at.width, height: at.height })
    }
  }
  return boxes
}

/** The boxes of the live page at `url`, which the browser reaches through `localOrigins` alone. */
export async function readLiveBoxes(
  url: string,
  localOrigins: readonly string[],
  options: LiveOptions = {},
): Promise<PageBox[]> {
  return boxesOf((await openLivePage(url, localOrigins, options)).tree)
}

/** The boxes of the saved file at `path`, opened offline. */
export async function readSavedBoxes(
  path: string,
  { tempRoot }: LiveOptions = {},
): Promise<PageBox[]> {
  const file = resolve(path)
  if (!(await stat(file)).isFile()) throw new Error(`${path} is not a regular file`)
  const { page } = await watchIsolated(pathToFileURL(file).href, { tempRoot })
  return boxesOf(page.tree)
}
