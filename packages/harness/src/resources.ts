// What a page shows of images, fonts and style: read from a live page and from a saved file in
// Chrome, then boiled down to what two pages can be compared by.
import { stat } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { declarationsOf, fontFacesOf } from './css.ts'
import { type LiveOptions, openLivePage } from './open-live.ts'
import {
  type SnapshotDocument,
  type SnapshotTree,
  STYLE_AT,
  TEXT_NODE,
  watchIsolated,
} from './open-offline.ts'
import type { LoadedResource, ResourceReads, StyleSheetText } from './resource-reads.ts'

const ELEMENT_NODE = 1
// A snapshot's index of -1 stands for no string.
const NO_STRING = -1

/** An image or a font that a page shows, found by what its bytes are and not by where it came from. */
interface ResourceUse {
  kind: 'image' | 'font'
  /** The SHA-256 of its bytes. */
  hash: string
  /** How much of the page it is: the area, in square pixels, of the boxes that show it. */
  weight: number
}

export interface PageResources {
  uses: ResourceUse[]
  /** Each declaration of each style sheet, as `selector{property:value}`, white space normalized. */
  declarations: string[]
}

const unquote = (text: string): string => text.trim().replace(/^(["'])(.*)\1$/, '$2')

/** An address without its fragment, which names a place in what is loaded and not what is loaded. */
const withoutFragment = (address: string): string => address.split('#')[0] ?? ''

/** What names a font family: CSS compares family names without regard to case. */
const familyKey = (family: string): string => unquote(family).toLowerCase()

/** The family that each font address belongs to, as the `@font-face` rules of the sheets say. */
function familiesOfFonts(sheets: readonly StyleSheetText[]): Map<string, string> {
  const families = new Map<string, string>()
  for (const { text, baseUrl } of sheets)
    for (const { family, addresses } of fontFacesOf(text))
      for (const address of addresses) {
        families.set(address, familyKey(family))
        // A relative address, or one that Chrome spells differently, is read against the sheet's.
        try {
          families.set(new URL(address, baseUrl || undefined).href, familyKey(family))
        } catch {
          // An address that cannot be read against this base is only found by how it was written.
        }
      }
  return families
}

const areaOf = ([, , width = 0, height = 0]: readonly number[]): number => width * height

/** What a laid-out node shows: how much room it takes and the font families that it names. */
interface Box {
  area: number
  fontFamilies: string[]
}

/** The boxes of a document by the index of their node; a node without a box has no entry. */
function boxesByNode({ layout }: SnapshotDocument, stringAt: (index: number) => string) {
  const boxes = new Map<number, Box>()
  for (const [box, node] of layout.nodeIndex.entries()) {
    const family = stringAt(layout.styles[box]?.[STYLE_AT.fontFamily] ?? NO_STRING)
    boxes.set(node, {
      area: areaOf(layout.bounds[box] ?? []),
      fontFamilies: family.split(',').map(familyKey),
    })
  }
  return boxes
}

/** A document of the page, with the strings that its indexes point into. */
interface PageDocument {
  document: SnapshotDocument
  stringAt: (index: number) => string
  boxes: Map<number, Box>
}

/** Every document of the tree, those of frames in other processes included. */
function documentsOf({ snapshot, frames }: SnapshotTree): PageDocument[] {
  // An index of -1 stands for no string.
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

/** Each `img` that has a box and a load of known bytes, weighed by its box. */
function imageUses(
  documents: readonly PageDocument[],
  loads: readonly LoadedResource[],
): ResourceUse[] {
  const hashOfAddress = new Map(
    loads.flatMap(({ urls, hash }) => urls.map((url) => [withoutFragment(url), hash] as const)),
  )
  const uses: ResourceUse[] = []
  for (const { document, stringAt, boxes } of documents) {
    const { nodes } = document
    // The address that an image shows is sparse: `index` lists the nodes that have one.
    const { index: imageNodes, value: addresses } = nodes.currentSourceURL
    const addressOfNode = new Map(
      imageNodes.map((node, at) => [node, stringAt(addresses[at] ?? NO_STRING)]),
    )
    for (const [node, box] of boxes) {
      const isImage = stringAt(nodes.nodeName[node] ?? NO_STRING) === 'IMG'
      const hash = hashOfAddress.get(withoutFragment(addressOfNode.get(node) ?? ''))
      if (nodes.nodeType[node] === ELEMENT_NODE && isImage && hash)
        uses.push({ kind: 'image', hash, weight: box.area })
    }
  }
  return uses
}

/** The area of the text boxes that name each font family, white space alone not counted. */
function textAreaByFamily(documents: readonly PageDocument[]): Map<string, number> {
  const area = new Map<string, number>()
  for (const { document, stringAt, boxes } of documents)
    for (const [node, box] of boxes) {
      const isText = document.nodes.nodeType[node] === TEXT_NODE
      if (!isText || stringAt(document.nodes.nodeValue[node] ?? NO_STRING).trim() === '') continue
      for (const family of new Set(box.fontFamilies))
        area.set(family, (area.get(family) ?? 0) + box.area)
    }
  return area
}

/**
 * The images and fonts that the page shows, each with the area that shows it, and the declarations
 * of its style sheets. An image is the `img` element's current source; a font weighs the boxes of
 * text that name its family, whichever of that family's fonts they show.
 */
function resourcesOf(tree: SnapshotTree, { loads, styleSheets }: ResourceReads): PageResources {
  const documents = documentsOf(tree)
  const uses = imageUses(
    documents,
    loads.filter(({ type }) => type === 'Image'),
  )
  const familyOfFont = familiesOfFonts(styleSheets)
  const areaOfFamily = textAreaByFamily(documents)
  // A family's area is shared among its fonts, each counted once whatever the times it was loaded.
  const fonts = new Map<string, { hash: string; family: string | undefined }>()
  for (const { urls, hash, type } of loads) {
    if (type !== 'Font') continue
    const family = urls.map((url) => familyOfFont.get(url)).find((found) => found !== undefined)
    fonts.set(hash, { hash, family })
  }
  const fontsOfFamily = Map.groupBy(fonts.values(), ({ family }) => family)
  for (const { hash, family } of fonts.values()) {
    // A font that no @font-face rule names has no text to weigh it by, and so weighs nothing.
    const area = family === undefined ? 0 : (areaOfFamily.get(family) ?? 0)
    uses.push({ kind: 'font', hash, weight: area / (fontsOfFamily.get(family)?.length ?? 1) })
  }
  // Chrome reports an imported sheet before or after the one that imports it, from load to load.
  const declarations = styleSheets.flatMap(({ text }) => declarationsOf(text)).sort()
  return { uses, declarations }
}

/** The reads of a page that was opened to be read; throws for one that was not. */
function readsOf(page: { resources: ResourceReads | undefined }): ResourceReads {
  if (!page.resources) throw new Error('the page was opened without reading its resources')
  return page.resources
}

/** What the live page at `url` shows of images, fonts and style; the origins are as for `openLivePage`. */
export async function readLiveResources(
  url: string,
  localOrigins: readonly string[],
  options: LiveOptions = {},
): Promise<PageResources> {
  const page = await openLivePage(url, localOrigins, { ...options, readResources: true })
  return resourcesOf(page.tree, readsOf(page))
}

/** What the saved file at `path` shows of images, fonts and style, opened offline. */
export async function readSavedResources(
  path: string,
  { tempRoot }: LiveOptions = {},
): Promise<PageResources> {
  const file = resolve(path)
  if (!(await stat(file)).isFile()) throw new Error(`${path} is not a regular file`)
  const { page } = await watchIsolated(pathToFileURL(file).href, { tempRoot, readResources: true })
  return resourcesOf(page.tree, readsOf(page))
}
