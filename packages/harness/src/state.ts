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

/** What a snapshot says of one document, with the lookups that the state of its elements needs. */
type Document = ReturnType<typeof documentsOf>[number]

/** A hash of the pixels inside a box of the image, kept within the image. */
function regionHash(
  { width: imageWidth, rgba }: Pixels,
  { x, y, width, height }: { x: number; y: number; width: number; height: number },
): string {
  const imageHeight = rgba.length / 4 / imageWidth
  const left = Math.max(0, Math.floor(x))
  const right = Math.min(imageWidth, Math.ceil(x + width))
  const hash = createHash('sha256')
  for (
    let row = Math.max(0, Math.floor(y));
    row < Math.min(imageHeight, Math.ceil(y + height));
    row += 1
  )
    hash.update(rgba.subarray((row * imageWidth + left) * 4, (row * imageWidth + right) * 4))
  return hash.digest('hex').slice(0, 16)
}

/** The attributes of an element, by name. */
function attributesOf({ document, stringAt }: Document, node: number): Map<string, string> {
  const attributes = new Map<string, string>()
  const pairs = document.nodes.attributes[node] ?? []
  for (let at = 0; at + 1 < pairs.length; at += 2)
    attributes.set(stringAt(pairs[at] ?? NO_STRING), stringAt(pairs[at + 1] ?? NO_STRING))
  return attributes
}

/** The text of an option, which is its text children: what the person sees. */
function optionText({ document, stringAt }: Document, node: number): string {
  const { nodeType, nodeValue, parentIndex } = document.nodes
  return nodeType
    .flatMap((type, child) =>
      type === TEXT_NODE && parentIndex[child] === node
        ? [stringAt(nodeValue[child] ?? NO_STRING)]
        : [],
    )
    .join('')
    .trim()
}

/**
 * The state of one element as a line of text, or undefined when it holds none. A canvas is read only
 * in the main document, as the boxes of a frame are not in the coordinates of the screenshot.
 */
function stateOfElement(
  page: Document,
  node: number,
  pixels: Pixels,
  isMainDocument: boolean,
): string | undefined {
  const { document, stringAt, boxes } = page
  const { inputChecked, inputValue, optionSelected } = document.nodes
  const name = stringAt(document.nodes.nodeName[node] ?? NO_STRING)
  const type = (attributesOf(page, node).get('type') ?? '').toLowerCase()
  const value = () => stringAt(inputValue.value[inputValue.index.indexOf(node)] ?? NO_STRING)
  const holdsValue = name === 'TEXTAREA' || (name === 'INPUT' && VALUE_TYPES.has(type))
  const box = boxes.get(node)
  if (name === 'INPUT' && (type === 'checkbox' || type === 'radio'))
    return `${type}:${inputChecked.index.includes(node) ? 'checked' : 'unchecked'}`
  if (holdsValue) return `value:${value()}`
  if (name === 'OPTION' && optionSelected.index.includes(node))
    return `option:${optionText(page, node)}`
  if (name === 'DIALOG') return `dialog:${box ? 'open' : 'closed'}`
  if (name === 'CANVAS' && box && isMainDocument) return `canvas:${regionHash(pixels, box)}`
  return undefined
}

/**
 * The state of the page, in the order of the snapshot. The value of a password, hidden or file
 * field is not state, as it may be a secret.
 */
function stateOf(tree: SnapshotTree, pixels: Pixels): PageState {
  const state: PageState = []
  for (const page of documentsOf(tree)) {
    const isMainDocument = page.document === tree.snapshot.documents[0]
    for (const [node, type] of page.document.nodes.nodeType.entries()) {
      const line =
        type === ELEMENT_NODE ? stateOfElement(page, node, pixels, isMainDocument) : undefined
      if (line !== undefined) state.push(line)
    }
  }
  return state
}

/** The state of a page that was opened with its screenshot. */
function stateOfPage(page: { tree: SnapshotTree; screenshot: Buffer | undefined }): PageState {
  if (!page.screenshot) throw new Error('the page was opened without a screenshot')
  return stateOf(page.tree, decodePng(page.screenshot))
}

/** The state of the live page at `url`, which the browser reaches through `localOrigins` alone. */
export async function readLiveState(
  url: string,
  localOrigins: readonly string[],
  options: LiveOptions = {},
): Promise<PageState> {
  return stateOfPage(await openLivePage(url, localOrigins, { ...options, readPixels: true }))
}

/** The state of the saved file at `path`, opened offline. */
export async function readSavedState(
  path: string,
  { tempRoot }: LiveOptions = {},
): Promise<PageState> {
  const file = resolve(path)
  if (!(await stat(file)).isFile()) throw new Error(`${path} is not a regular file`)
  const { page } = await watchIsolated(pathToFileURL(file).href, { tempRoot, readPixels: true })
  return stateOfPage(page)
}
