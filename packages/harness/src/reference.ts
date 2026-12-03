// The text that Chrome shows, read from a live page and from a saved file through the debugging
// interface, as the reference that a saved file's text is scored against.
import { stat } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { type LiveOptions, openLivePage } from './open-live.ts'
import { type Snapshot, TEXT_NODE, watchIsolated } from './open-offline.ts'

// Elements whose pages the snapshot lists as documents of their own, or leaves out.
const FRAME_ELEMENTS = new Set(['IFRAME', 'FRAME', 'OBJECT', 'EMBED'])

interface BoxStyles {
  visibility: string
  opacity: string
  contentVisibility: string
}

/** What the text of a text node looks like on screen: runs of white space are one space. */
const collapse = (text: string): string => text.replace(/\s+/g, ' ').trim()

/** Whether a box with these styles hides what it holds, as opposed to only its own text. */
const hidesContent = ({ opacity, contentVisibility }: BoxStyles): boolean =>
  opacity === '0' || contentVisibility === 'hidden'

const frameError = () => new Error('the page has a frame, which is not read yet')

/**
 * The text that the page shows, one entry for each text node, in the order of the snapshot, which
 * lists slotted nodes under their slots. A text is shown when it has a box, its `visibility` is
 * visible, and no box around it has an `opacity` of zero or a `content-visibility` of hidden. The
 * last matters because a closed `details` and an element with `hidden="until-found"` keep their
 * boxes. What it leaves out: text that only the size, the position, the colour or a clip hides;
 * the markers of lists and the content of `::before` and `::after`, which are no text nodes; and
 * the values of form fields.
 *
 * Throws when the page has a frame, as the text of frames is not read yet.
 */
export function visibleText({ documents, strings }: Snapshot): string[] {
  const stringAt = (index = -1) => strings[index] ?? ''
  const [document, ...others] = documents
  if (!document || others.length > 0) throw frameError()
  const { nodes, layout } = document
  if (nodes.nodeName.some((name) => FRAME_ELEMENTS.has(stringAt(name)))) throw frameError()

  // A node with no box has no entry, and so is not shown.
  const stylesOfNode = new Map<number, BoxStyles>()
  for (const [box, node] of layout.nodeIndex.entries()) {
    const [visibility = '', opacity = '', contentVisibility = ''] = (layout.styles[box] ?? []).map(
      stringAt,
    )
    stylesOfNode.set(node, { visibility, opacity, contentVisibility })
  }
  const hasHidingAround = (node: number): boolean => {
    for (let at = nodes.parentIndex[node] ?? -1; at >= 0; at = nodes.parentIndex[at] ?? -1) {
      const styles = stylesOfNode.get(at)
      if (styles && hidesContent(styles)) return true
    }
    return false
  }
  const isShown = (node: number): boolean => {
    const styles = stylesOfNode.get(node)
    return styles?.visibility === 'visible' && !hidesContent(styles) && !hasHidingAround(node)
  }
  const lines: string[] = []
  for (const [node, type] of nodes.nodeType.entries()) {
    if (type !== TEXT_NODE || !isShown(node)) continue
    const line = collapse(stringAt(nodes.nodeValue[node]))
    if (line !== '') lines.push(line)
  }
  return lines
}

/**
 * The text that Chrome shows of the live page at `url`, which the browser reaches through
 * `localOrigins` alone. Throws as `openLivePage` and `visibleText` do.
 */
export async function readLiveText(
  url: string,
  localOrigins: readonly string[],
  options: LiveOptions = {},
): Promise<string[]> {
  return visibleText((await openLivePage(url, localOrigins, options)).snapshot)
}

/**
 * The text that Chrome shows of the saved file at `path`, opened offline. Unlike `checkOffline`, it
 * reports nothing else the browser sees. Throws when `path` is not a regular file, as `visibleText`
 * does, and when the browser or the page fails.
 */
export async function readSavedText(
  path: string,
  { tempRoot }: LiveOptions = {},
): Promise<string[]> {
  const file = resolve(path)
  if (!(await stat(file)).isFile()) throw new Error(`${path} is not a regular file`)
  const { page } = await watchIsolated(pathToFileURL(file).href, { tempRoot })
  return visibleText(page.snapshot)
}
