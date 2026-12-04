// What a page shows of images, fonts and style: read from a live page and from a saved file in
// Chrome, then boiled down to what two pages can be compared by.
import { stat } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { type LiveOptions, openLivePage } from './open-live.ts'
import {
  type SnapshotDocument,
  type SnapshotTree,
  STYLE_AT,
  watchIsolated,
} from './open-offline.ts'
import type { ResourceReads, StyleSheetText } from './resource-reads.ts'

const ELEMENT_NODE = 1
const TEXT_NODE = 3

/** An image or a font that a page shows, found by what its bytes are and not by where it came from. */
export interface ResourceUse {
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

const squeeze = (text: string): string => text.replace(/\s+/g, ' ').trim()

/**
 * The declarations of the plain rules of a style sheet. A rule inside another, such as in a media
 * query, is not read, nor are `@import` and `@font-face`; each address in a value is dropped, as a
 * saved file holds the bytes of what it names.
 */
export function declarationsOf(css: string): string[] {
  const rules = css
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/@import[^;]*;/g, ' ')
    .replace(/@font-face\s*\{[^}]*\}/g, ' ')
  const found: string[] = []
  for (const [, selector = '', body = ''] of rules.matchAll(/([^{}@][^{}]*)\{([^{}]*)\}/g))
    for (const declaration of body.split(';')) {
      const [property = '', ...value] = declaration.split(':')
      if (squeeze(property) === '') continue
      const plain = squeeze(value.join(':')).replace(/url\([^)]*\)/g, 'url()')
      found.push(`${squeeze(selector)}{${squeeze(property).toLowerCase()}:${plain}}`)
    }
  return found
}

const unquote = (text: string): string => text.trim().replace(/^(["'])(.*)\1$/, '$2')

/** The family that each font address belongs to, as the `@font-face` rules of the sheets say. */
function familiesOfFonts(sheets: readonly StyleSheetText[]): Map<string, string> {
  const families = new Map<string, string>()
  for (const { text, baseUrl } of sheets)
    for (const [, body = ''] of text.matchAll(/@font-face\s*\{([^}]*)\}/g)) {
      const family = unquote(/font-family\s*:\s*([^;]+)/.exec(body)?.[1] ?? '')
      for (const [, , address = ''] of body.matchAll(/url\(\s*(["']?)(.*?)\1\s*\)/g))
        if (family !== '') families.set(new URL(address, baseUrl || undefined).href, family)
    }
  return families
}

const areaOf = ([, , width = 0, height = 0]: readonly number[]): number => width * height

/** The nodes of the document that have a box, by node index, with the box's area and style values. */
function boxesOf({ nodes, layout }: SnapshotDocument, stringAt: (index: number) => string) {
  const boxes = new Map<number, { area: number; fontFamilies: string[] }>()
  for (const [box, node] of layout.nodeIndex.entries()) {
    const family = stringAt(layout.styles[box]?.[STYLE_AT.fontFamily] ?? -1)
    const fontFamilies = family.split(',').map(unquote)
    boxes.set(node, { area: areaOf(layout.bounds[box] ?? []), fontFamilies })
  }
  return { nodes, boxes }
}

/** Every document of the tree, those of frames in other processes included. */
function documentsOf({
  snapshot,
  frames,
}: SnapshotTree): { snapshot: SnapshotTree['snapshot']; document: SnapshotDocument }[] {
  return [
    ...snapshot.documents.map((document) => ({ snapshot, document })),
    ...[...frames.values()].flatMap(documentsOf),
  ]
}

/**
 * The images and fonts that the page shows, each with the area that shows it, and the declarations
 * of its style sheets. An image is the `img` element's current source; a font weighs the boxes of
 * text that name its family, whichever of that family's fonts they show.
 */
export function resourcesOf(
  tree: SnapshotTree,
  { loads, styleSheets }: ResourceReads,
): PageResources {
  const hashOfImage = new Map(
    loads.filter(({ type }) => type === 'Image').map((load) => [load.url, load.hash]),
  )
  const families = familiesOfFonts(styleSheets)
  const fonts = loads.filter(({ type }) => type === 'Font')
  const weightOfFamily = new Map<string, number>()
  const uses: ResourceUse[] = []
  for (const { snapshot, document } of documentsOf(tree)) {
    const stringAt = (index: number) => snapshot.strings[index] ?? ''
    const { nodes, boxes } = boxesOf(document, stringAt)
    const { index, value } = nodes.currentSourceURL
    for (const [node, type] of nodes.nodeType.entries()) {
      const box = boxes.get(node)
      if (!box) continue
      if (type === ELEMENT_NODE && stringAt(nodes.nodeName[node] ?? -1) === 'IMG') {
        const hash = hashOfImage.get(stringAt(value[index.indexOf(node)] ?? -1))
        if (hash) uses.push({ kind: 'image', hash, weight: box.area })
      } else if (type === TEXT_NODE) {
        for (const family of new Set(box.fontFamilies))
          weightOfFamily.set(family, (weightOfFamily.get(family) ?? 0) + box.area)
      }
    }
  }
  for (const { url, hash } of fonts)
    uses.push({ kind: 'font', hash, weight: weightOfFamily.get(families.get(url) ?? '') ?? 0 })
  // Chrome reports an imported sheet before or after the one that imports it, from load to load.
  const declarations = styleSheets.flatMap(({ text }) => declarationsOf(text)).sort()
  return { uses, declarations }
}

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
