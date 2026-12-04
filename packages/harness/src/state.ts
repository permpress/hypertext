// The state that a page holds and shows: what is checked, typed and selected in its forms, whether
// its dialogs are open, and what is drawn in its canvases. Read from a live page, where a script may
// have set it, and from a saved file, where it must be in the markup.
import { createHash } from 'node:crypto'
import { stat } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { type LiveOptions, openLivePage } from './open-live.ts'
import { ELEMENT_NODE, type SnapshotTree, TEXT_NODE, watchIsolated } from './open-offline.ts'
import { documentsOf, NO_STRING } from './page-documents.ts'
import { decodePng, type Pixels } from './png.ts'

/** Each piece of state as a line of text, such as `checkbox:checked` or `value:Ada`. */
export type PageState = string[]

/** Input types whose value is a thing that the person typed or chose, and is not a secret. */
const VALUE_TYPES = new Set([
  '',
  'text',
  'search',
  'email',
  'url',
  'tel',
  'number',
  'date',
  'range',
])

/** A hash of the pixels in a box of an image, so that two drawings are the same only if they match. */
function regionHash({ width, rgba }: Pixels, x: number, y: number, w: number, h: number): string {
  const hash = createHash('sha256')
  for (
    let row = Math.floor(y);
    row < Math.min(Math.ceil(y + h), rgba.length / 4 / width);
    row += 1
  ) {
    const from = (row * width + Math.floor(x)) * 4
    hash.update(rgba.subarray(from, from + Math.ceil(w) * 4))
  }
  return hash.digest('hex').slice(0, 16)
}

/**
 * The state of the page, in the order of the snapshot, those of frames included except for canvases
 * inside frames, whose boxes are not in the coordinates of the screenshot. The value of a password,
 * hidden or file field is not state, as it may be a secret.
 */
function stateOf(tree: SnapshotTree, pixels: Pixels): PageState {
  const state: PageState = []
  for (const { document, stringAt, boxes } of documentsOf(tree)) {
    const { nodes } = document
    const checked = new Set(nodes.inputChecked.index)
    const selected = new Set(nodes.optionSelected.index)
    const valueOfNode = new Map(
      nodes.inputValue.index.map((node, at) => [
        node,
        stringAt(nodes.inputValue.value[at] ?? NO_STRING),
      ]),
    )
    // The text of an option is that of its text children, which is what the person sees.
    const textOfNode = (node: number): string =>
      nodes.nodeType
        .flatMap((type, child) =>
          type === TEXT_NODE && nodes.parentIndex[child] === node
            ? [stringAt(nodes.nodeValue[child] ?? NO_STRING)]
            : [],
        )
        .join('')
        .trim()
    for (const [node, type] of nodes.nodeType.entries()) {
      if (type !== ELEMENT_NODE) continue
      const name = stringAt(nodes.nodeName[node] ?? NO_STRING)
      const attributes = new Map<string, string>()
      const pairs = nodes.attributes[node] ?? []
      for (let at = 0; at + 1 < pairs.length; at += 2)
        attributes.set(stringAt(pairs[at] ?? NO_STRING), stringAt(pairs[at + 1] ?? NO_STRING))
      const inputType = (attributes.get('type') ?? '').toLowerCase()
      if (name === 'INPUT' && (inputType === 'checkbox' || inputType === 'radio'))
        state.push(`${inputType}:${checked.has(node) ? 'checked' : 'unchecked'}`)
      else if (name === 'INPUT' && VALUE_TYPES.has(inputType))
        state.push(`value:${valueOfNode.get(node) ?? ''}`)
      else if (name === 'TEXTAREA') state.push(`value:${valueOfNode.get(node) ?? ''}`)
      else if (name === 'OPTION' && selected.has(node)) state.push(`option:${textOfNode(node)}`)
      else if (name === 'DIALOG') state.push(`dialog:${boxes.has(node) ? 'open' : 'closed'}`)
      else if (name === 'CANVAS') {
        const box = boxes.get(node)
        if (box && document === tree.snapshot.documents[0])
          state.push(`canvas:${regionHash(pixels, box.x, box.y, box.width, box.height)}`)
      }
    }
  }
  return state
}

function stateOfReport(page: { tree: SnapshotTree; screenshot: Buffer | undefined }): PageState {
  if (!page.screenshot) throw new Error('the page was opened without a screenshot')
  return stateOf(page.tree, decodePng(page.screenshot))
}

/** The state of the live page at `url`, which the browser reaches through `localOrigins` alone. */
export async function readLiveState(
  url: string,
  localOrigins: readonly string[],
  options: LiveOptions = {},
): Promise<PageState> {
  return stateOfReport(await openLivePage(url, localOrigins, { ...options, readPixels: true }))
}

/** The state of the saved file at `path`, opened offline. */
export async function readSavedState(
  path: string,
  { tempRoot }: LiveOptions = {},
): Promise<PageState> {
  const file = resolve(path)
  if (!(await stat(file)).isFile()) throw new Error(`${path} is not a regular file`)
  const { page } = await watchIsolated(pathToFileURL(file).href, { tempRoot, readPixels: true })
  return stateOfReport(page)
}
