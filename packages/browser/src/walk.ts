import {
  type Attribute,
  type CaptureOptions,
  type CaptureRecord,
  type ElementOp,
  type FrameRecord,
  type GettersSource,
  type Loss,
  type NodeOp,
  PackmeinError,
  RECORD_LIMITS,
  type ReportFlag,
  type TextOp,
} from '@packmein/core'
import type { SavedGetters } from './getters.ts'
import type { Installed } from './install.ts'

export interface WalkOptions {
  limits?: Pick<NonNullable<CaptureOptions['limits']>, 'nodes'>
}

export interface WalkResult {
  /** The address of the document, as the saved getter reads it. */
  url: string
  records: CaptureRecord[]
  losses: Loss[]
  getters: GettersSource
  flags: ReportFlag[]
}

/** What `readTree` finds, before it is cut into records. */
export interface Tree {
  url: string
  compatMode: FrameRecord['compatMode']
  /** Elements and text in document order; parents come first. */
  ops: (ElementOp | TextOp)[]
  losses: Loss[]
}

const HTML = 'http://www.w3.org/1999/xhtml'
const SVG = 'http://www.w3.org/2000/svg'
const MATH = 'http://www.w3.org/1998/Math/MathML'
const ELEMENT_NODE = 1
const TEXT_NODE = 3
/** The most distinct element names that one loss lists. */
const MAX_NAMES_LISTED = 20
const MAX_NAME_LENGTH = 40

function refuse(message: string): never {
  throw new PackmeinError('INVALID_INPUT', message)
}

/**
 * The node limit: a missing one means the default, and a value that is not a count, or is over
 * what a record can hold, is refused. Only own data properties are read: an option that a page put
 * on `Object.prototype` is not the host's.
 */
function nodeLimitOf(saved: SavedGetters, options: WalkOptions): number {
  const limits = saved.ownValue(options, 'limits')
  const limit =
    typeof limits === 'object' && limits !== null ? saved.ownValue(limits, 'nodes') : undefined
  if (limit === undefined) return RECORD_LIMITS.nodes
  // Operators only, as the page may have replaced `Number` and `Math`. Written as a negation so
  // that NaN, which fails every comparison, is refused.
  if (typeof limit !== 'number' || !(limit >= 0 && limit % 1 === 0)) {
    refuse('limits.nodes is not a non-negative integer')
  }
  if (limit > RECORD_LIMITS.nodes) {
    refuse(`limits.nodes is over the ${RECORD_LIMITS.nodes} nodes that a capture may hold`)
  }
  return limit
}

function namespaceOf(uri: string | null): ElementOp['namespace'] | undefined {
  // Comparisons, not a lookup table: a table is an object that the page's prototypes can reach.
  if (uri === HTML) return 'html'
  if (uri === SVG) return 'svg'
  return uri === MATH ? 'math' : undefined
}

/** Counts the elements that a loss names, by name, in the order each name first appears. */
function createNameCounts(saved: SavedGetters) {
  const counts = saved.plain() as Record<string, number>
  const names: string[] = []
  return {
    note(name: string): void {
      const shown = name.length > MAX_NAME_LENGTH ? '(long name)' : name
      const before = counts[shown]
      if (before === undefined) saved.append(names, shown)
      counts[shown] = (before ?? 0) + 1
    },
    detail(): string {
      let text = ''
      // biome-ignore lint/complexity/useMathMinMax: the page may have replaced `Math`
      const listed = names.length < MAX_NAMES_LISTED ? names.length : MAX_NAMES_LISTED
      for (let at = 0; at < listed; at++) {
        const name = names[at] as string
        text += `${at > 0 ? ', ' : ''}${name} (${counts[name]})`
      }
      return names.length > listed ? `${text}, and ${names.length - listed} more` : text
    },
    isEmpty: () => names.length === 0,
  }
}

type NameCounts = ReturnType<typeof createNameCounts>

function readText(saved: SavedGetters, node: Node, id: number, parent: number): TextOp {
  const text = saved.call(saved.data, node)
  if (text.length > RECORD_LIMITS.textLength) {
    refuse(
      `the text of node ${id} is ${text.length} code units, over textLength (${RECORD_LIMITS.textLength})`,
    )
  }
  return { op: 'text', id, parent, text }
}

/**
 * The value that the file keeps for a link: the resolved address, so that a relative link still
 * leads somewhere, except for a link that only names a place in the page.
 */
function linkValue(saved: SavedGetters, element: Element, name: string, raw: string): string {
  if (raw.length > 0 && raw[0] === '#') return raw
  return saved.call(name === 'a' ? saved.anchorHref : saved.areaHref, element)
}

function readAttributes(
  saved: SavedGetters,
  element: Element,
  id: number,
  namespace: ElementOp['namespace'],
  name: string,
): Attribute[] {
  const { call } = saved
  const map = call(saved.attributes, element)
  const length = call(saved.attributesLength, map)
  if (length > RECORD_LIMITS.attributesPerElement) {
    refuse(
      `element ${id} holds ${length} attributes, over attributesPerElement (${RECORD_LIMITS.attributesPerElement})`,
    )
  }
  const isLink = namespace === 'html' && (name === 'a' || name === 'area')
  const isInput = namespace === 'html' && name === 'input'
  const attributes: Attribute[] = []
  for (let at = 0; at < length; at++) {
    const attr = call(saved.attributesItem, map, [at])
    if (attr === null) continue
    const attributeName = call(saved.attrName, attr)
    const attributeNamespace = call(saved.attrNamespaceURI, attr)
    const isPlain = attributeNamespace === null
    // Typed and default text of a field is a secret until form text is read reads it by its rules.
    if (isInput && isPlain && attributeName === 'value') continue
    let value = call(saved.attrValue, attr)
    if (value.length > RECORD_LIMITS.attributeLength) {
      refuse(
        `attribute "${attributeName.length > MAX_NAME_LENGTH ? '(long name)' : attributeName}" of element ${id} holds ${value.length} code units, over attributeLength (${RECORD_LIMITS.attributeLength})`,
      )
    }
    if (isLink && isPlain && attributeName === 'href')
      value = linkValue(saved, element, name, value)
    // A literal, not an assignment: a setter on `Object.prototype` cannot catch a literal.
    saved.append(
      attributes,
      attributeNamespace === null
        ? { name: attributeName, value }
        : { name: attributeName, namespace: attributeNamespace, value },
    )
  }
  return attributes
}

function readElement(
  saved: SavedGetters,
  element: Element,
  id: number,
  parent: number,
  shadowRoots: NameCounts,
): ElementOp {
  const { call } = saved
  const namespace = namespaceOf(call(saved.namespaceURI, element))
  if (namespace === undefined) {
    refuse(`element ${id} is in a namespace other than HTML, SVG and MathML`)
  }
  const name = call(saved.localName, element)
  if (call(saved.shadowRoot, element) !== null) shadowRoots.note(name)
  const attributes = readAttributes(saved, element, id, namespace, name)
  return { op: 'element', id, parent, namespace, name, attributes }
}

/**
 * Reads the light tree of `document` once, through the saved functions only. It runs no page code
 * and changes nothing, so the tree it returns is one instant of the page. Throws `INVALID_INPUT`
 * for a document that is not HTML and for anything over a limit.
 *
 * The text of a `textarea` is not read: typed and default text are secrets until form text is read.
 * Comments, processing instructions and CDATA are skipped, and so is a `template`'s content,
 * which is not part of the light tree.
 */
export function readTree(document: Document, saved: SavedGetters, nodeLimit: number): Tree {
  const { call, append } = saved
  if (call(saved.contentType, document) !== 'text/html') refuse('the document is not text/html')
  const root = call(saved.documentElement, document)
  if (root === null) refuse('the document has no root element')

  const ops: (ElementOp | TextOp)[] = []
  const shadowRoots = createNameCounts(saved)
  // `open[depth]` is the element whose children are being read and `openIds[depth]` is its id;
  // depth -1 means that no element is open yet.
  const open = saved.plain() as Record<number, Node>
  const openIds = saved.plain() as Record<number, number>
  let nodeCount = 0
  let depth = -1
  let next: Node | null = root

  while (next !== null) {
    const node: Node = next
    const type = call(saved.nodeType, node)
    const parent = depth < 0 ? 0 : (openIds[depth] as number)
    let firstChild: Node | null = null
    if (type === ELEMENT_NODE || type === TEXT_NODE) {
      nodeCount += 1
      if (nodeCount > nodeLimit) {
        refuse(`the page holds more than ${nodeLimit} nodes (limits.nodes)`)
      }
    }
    if (type === TEXT_NODE) {
      append(ops, readText(saved, node, nodeCount, parent))
    } else if (type === ELEMENT_NODE) {
      const element = readElement(saved, node as Element, nodeCount, parent, shadowRoots)
      if (depth < 0 && (element.namespace !== 'html' || element.name !== 'html')) {
        refuse('the root element is not html')
      }
      append(ops, element)
      const keepsChildren = !(element.namespace === 'html' && element.name === 'textarea')
      firstChild = keepsChildren ? call(saved.firstChild, node) : null
      if (firstChild !== null) {
        depth += 1
        open[depth] = node
        openIds[depth] = element.id
      }
    }
    if (firstChild !== null) {
      next = firstChild
      continue
    }
    // A leaf: go on to the next sibling, or to the next sibling of the nearest parent that has one.
    next = depth >= 0 ? call(saved.nextSibling, node) : null
    while (next === null && depth >= 0) {
      const closed = open[depth] as Node
      depth -= 1
      next = depth >= 0 ? call(saved.nextSibling, closed) : null
    }
  }

  const losses: Loss[] = []
  if (!shadowRoots.isEmpty()) {
    append(losses, {
      code: 'shadow-root-dropped',
      detail: `open shadow roots on ${shadowRoots.detail()}`,
    })
  }
  return {
    url: call(saved.url, document),
    compatMode: call(saved.compatMode, document) === 'BackCompat' ? 'quirks' : 'standards',
    ops,
    losses,
  }
}

/**
 * Cuts the ops of a tree into `nodes` records after the `frame` record. The records are the same
 * for the same tree, so two reads of one page can be compared record by record.
 */
function recordsOf(saved: SavedGetters, tree: Tree): CaptureRecord[] {
  const records: CaptureRecord[] = []
  saved.append(records, { kind: 'frame', frame: 0, url: tree.url, compatMode: tree.compatMode })
  for (let start = 0; start < tree.ops.length; start += RECORD_LIMITS.opsPerBatch) {
    const batch: NodeOp[] = []
    const batchEnd = start + RECORD_LIMITS.opsPerBatch
    // biome-ignore lint/complexity/useMathMinMax: the page may have replaced `Math`
    const end = batchEnd < tree.ops.length ? batchEnd : tree.ops.length
    for (let at = start; at < end; at++) saved.append(batch, tree.ops[at])
    saved.append(records, { kind: 'nodes', frame: 0, ops: batch })
  }
  return records
}

function appendAll<Item>(saved: SavedGetters, target: Item[], items: readonly Item[]): void {
  for (let at = 0; at < items.length; at++) saved.append(target, items[at])
}

/**
 * One synchronous copy of the page, read only through the functions that `installed` saved. It
 * never awaits and changes nothing, except that a late install adds a frame to compare with. A host
 * with an open shadow root is recorded without it and adds the loss `shadow-root-dropped`.
 */
export function walkInstalled(
  document: Document,
  installed: Installed,
  options: WalkOptions = {},
): WalkResult {
  const { saved } = installed
  const tree = readTree(document, saved, nodeLimitOf(saved, options))
  const judgement = installed.judge === undefined ? undefined : installed.judge(document, tree)
  // Loops, not spread: the page may have replaced the array iterator. Losses read: the install's,
  // the late judgement's, then the tree's.
  const losses: Loss[] = []
  appendAll(saved, losses, installed.losses)
  if (judgement !== undefined) appendAll(saved, losses, judgement.losses)
  appendAll(saved, losses, tree.losses)
  const flags: ReportFlag[] = []
  appendAll(saved, flags, installed.flags)
  if (judgement !== undefined) appendAll(saved, flags, judgement.flags)
  return {
    url: tree.url,
    records: recordsOf(saved, tree),
    losses,
    getters: judgement === undefined ? installed.getters : judgement.getters,
    flags,
  }
}

/**
 * `walkInstalled`, or the copy of it that a hook made at document start when `installed` came from
 * a hook: a page that replaced a built-in since cannot change the code that reads it.
 */
export function walk(
  document: Document,
  installed: Installed,
  options: WalkOptions = {},
): WalkResult {
  return installed.walk === undefined
    ? walkInstalled(document, installed, options)
    : installed.walk(document, options)
}
