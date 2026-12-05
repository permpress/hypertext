import { PackmeinError } from './errors.ts'
import { boundsViolation, RECORD_LIMITS } from './limits.ts'
import { createLossLog, type LossCode, type LossLog } from './losses.ts'
import type {
  Attribute,
  ElementOp,
  FrameId,
  FrameRecord,
  NodeId,
  NodeOp,
  ResourceHandle,
  ResourceRecord,
  StateRecord,
  StylesheetRecord,
  TextOp,
} from './records.ts'
import type { Loss } from './report.ts'
import {
  ADDRESS_ATTRIBUTES,
  ATTRIBUTE_NAME,
  DROPPED_ATTRIBUTE_PREFIXES,
  ELEMENT_NAME,
  EMBEDDING_ELEMENTS,
  FOREIGN_LOOKALIKE_ELEMENTS,
  HEAD_HAZARD_ELEMENTS,
  isKeptLinkAddress,
  LEADING_NEWLINE_ELEMENTS,
  LINK_ELEMENTS,
  MAX_DIR_LENGTH,
  MAX_ELEMENT_DEPTH,
  MAX_LANG_LENGTH,
  POLICY,
  RENAMED_TO_PRE,
  RESOURCE_SLOTS,
  SCRIPTING_ELEMENTS,
  TEXT_ONLY_ELEMENTS,
  VOID_ELEMENTS,
} from './rules.ts'
import type { TreeDocument, TreeElement } from './tree.ts'

export interface ResourceUse {
  handle: ResourceHandle
  /** The unique text that stands where the base64 of the resource goes. */
  token: string
  mediaType: string
}

export interface SerializedFrame {
  html: string
  /** What a correct parser must read from `html`. */
  tree: TreeDocument
  losses: Loss[]
  uses: ResourceUse[]
}

export interface SerializeContext {
  resources: ReadonlyMap<ResourceHandle, ResourceRecord>
  /** From `chooseTokenPrefix`, over every string of the capture. */
  tokenPrefix: string
  /** The counter part of the next token, from one `createTokenCounter` for the whole capture. */
  nextToken: () => string
  /** The most UTF-16 code units one frame may write; `DEFAULT_SKELETON_LENGTH` if absent. */
  maxSkeletonLength?: number
}

/** A string cannot pass about 2^29 code units, so a frame is refused well before that. */
const DEFAULT_SKELETON_LENGTH = 2 ** 27
const NONCE_BYTES = 16
const NONCE_HEX_LENGTH = NONCE_BYTES * 2
const NONCE_PATTERN = new RegExp(`^[0-9a-f]{${NONCE_HEX_LENGTH}}$`)
const NONCE_ATTEMPTS = 4
const COUNTER_WIDTH = 8
const TOKEN_COUNTER = new RegExp(`^[a-z0-9]{${COUNTER_WIDTH}}$`)
const COUNTER_BASE = 36
const COUNTER_LIMIT = COUNTER_BASE ** COUNTER_WIDTH
/** Lowercase letters and digits are base64 characters that no escaping or case folding changes. */
const TOKEN_PREFIX = /^[a-z0-9]+$/
const WHITESPACE_ONLY = /^[\t\n\f\r ]*$/

/** Core names no `crypto` type, so the one global it needs is described here. */
interface SecureRandom {
  getRandomValues: (bytes: Uint8Array) => Uint8Array
}

function secureRandomHex(byteCount: number): string {
  const secureRandom = (globalThis as { crypto?: SecureRandom }).crypto
  if (!secureRandom) {
    throw new PackmeinError(
      'UNSAFE_OUTPUT',
      'no secure random source to draw the token prefix from',
    )
  }
  const bytes = secureRandom.getRandomValues(new Uint8Array(byteCount))
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

/**
 * Draws `pm` and 32 random hex characters, again if any string holds them. `randomHex` is a
 * parameter so that tests can supply a fixed source. A page cannot guess a
 * nonce, so it cannot forge a token by splitting the prefix around an element that is dropped.
 */
export function chooseTokenPrefix(
  strings: Iterable<string>,
  randomHex: (bytes: number) => string = secureRandomHex,
): string {
  const pageStrings = [...strings]
  for (let attempt = 0; attempt < NONCE_ATTEMPTS; attempt += 1) {
    const nonce = randomHex(NONCE_BYTES)
    if (!NONCE_PATTERN.test(nonce)) {
      throw new PackmeinError('UNSAFE_OUTPUT', 'the random source did not give 32 hex characters')
    }
    const prefix = `pm${nonce}`
    if (!pageStrings.some((text) => text.includes(prefix))) return prefix
  }
  throw new PackmeinError('UNSAFE_OUTPUT', 'the random source keeps repeating a prefix')
}

/** Counts from 0 in base 36, padded to 8 characters, so no token is the start of another. */
export function createTokenCounter(): () => string {
  let count = 0
  return () => {
    if (count >= COUNTER_LIMIT) {
      throw new PackmeinError('INVALID_INPUT', 'too many tokens in one capture')
    }
    const counter = count.toString(COUNTER_BASE).padStart(COUNTER_WIDTH, '0')
    count += 1
    return counter
  }
}

function invalidInput(frame: FrameId, message: string): PackmeinError {
  return new PackmeinError('INVALID_INPUT', `frame ${frame}: ${message}`)
}

interface SourceElement {
  op: ElementOp
  children: SourceChild[]
}
type SourceChild = SourceElement | TextOp

function isElement(child: SourceChild): child is SourceElement {
  return 'children' in child
}

type PlacedNode =
  | { kind: 'element'; source: SourceElement; depth: number }
  | { kind: 'text' }
  /** A shadow root, or something inside one; shadow roots are not written yet. */
  | { kind: 'unwritten' }

function isRecordObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

/** A copy of one attribute, with each property read once, or `undefined` if it has a forbidden shape. */
function copyAttribute(value: unknown): Attribute | undefined {
  if (!isRecordObject(value)) return undefined
  const { name, namespace, value: attributeValue } = value
  if (typeof name !== 'string') return undefined
  if (namespace !== undefined && typeof namespace !== 'string') return undefined
  const copied: Attribute = { name, value: '' }
  if (namespace !== undefined) copied.namespace = namespace
  if (typeof attributeValue === 'string') {
    copied.value = attributeValue
  } else if (isRecordObject(attributeValue) && typeof attributeValue.resource === 'string') {
    copied.value = { resource: attributeValue.resource }
  } else {
    return undefined
  }
  return copied
}

function copyAttributes(value: unknown): Attribute[] | undefined {
  if (!Array.isArray(value)) return undefined
  const copies: Attribute[] = []
  // An index loop, because a sparse array has holes that `every` and `map` skip.
  for (let index = 0; index < value.length; index += 1) {
    const copy = copyAttribute(value[index])
    if (!copy) return undefined
    copies.push(copy)
  }
  return copies
}

/**
 * A plain copy of one operation, or `undefined` for a shape no record has. Records may come from
 * a page, so each property is read once, here, and only the copy is judged and written: a getter
 * cannot show one value to a check and another to the writer.
 */
function copyOperation(op: unknown): NodeOp | undefined {
  if (!isRecordObject(op)) return undefined
  const { id, parent, host, text, name, namespace, mode } = op
  if (typeof id !== 'number' || !Number.isInteger(id)) return undefined
  switch (op.op) {
    case 'text':
      if (typeof parent !== 'number' || !Number.isInteger(parent) || typeof text !== 'string') {
        return undefined
      }
      return { op: 'text', id, parent, text }
    case 'shadow':
      if (typeof host !== 'number' || !Number.isInteger(host)) return undefined
      return { op: 'shadow', id, host, mode: mode === 'closed' ? 'closed' : 'open' }
    case 'element': {
      const attributes = copyAttributes(op.attributes)
      const isNamespace = namespace === 'html' || namespace === 'svg' || namespace === 'math'
      if (typeof parent !== 'number' || !Number.isInteger(parent) || typeof name !== 'string') {
        return undefined
      }
      if (!isNamespace || !attributes) return undefined
      return { op: 'element', id, parent, namespace, name, attributes }
    }
    default:
      return undefined
  }
}

/** Refuses what no document has, and what is over the limits, before anything is read deeply. */
function copyAndCheckBounds(frame: FrameId, ops: unknown): NodeOp[] {
  if (!Array.isArray(ops)) throw invalidInput(frame, 'the operations are not a list')
  if (ops.length > RECORD_LIMITS.nodes) {
    throw invalidInput(frame, `${ops.length} operations, over ${RECORD_LIMITS.nodes}`)
  }
  const copies: NodeOp[] = []
  for (let index = 0; index < ops.length; index += 1) {
    const copy = copyOperation(ops[index])
    if (!copy) throw invalidInput(frame, `operation ${index} has a shape no record has`)
    copies.push(copy)
  }
  for (let start = 0; start < copies.length; start += RECORD_LIMITS.opsPerBatch) {
    const batch = copies.slice(start, start + RECORD_LIMITS.opsPerBatch)
    const violation = boundsViolation({ kind: 'nodes', frame, ops: batch })
    if (violation) throw invalidInput(frame, violation)
  }
  return copies
}

/** Builds the tree of operations, and refuses an order or a shape that no document has. */
function buildSource(frame: FrameId, rawOps: unknown, log: LossLog): SourceElement {
  const ops = copyAndCheckBounds(frame, rawOps)
  const placed = new Map<NodeId, PlacedNode>()
  let root: SourceElement | undefined

  for (const op of ops) {
    if (op.id === 0 || placed.has(op.id)) {
      throw invalidInput(frame, `node id ${op.id} is not unique`)
    }
    if (op.op === 'shadow') {
      const host = placed.get(op.host)
      if (host?.kind !== 'element' && host?.kind !== 'unwritten') {
        throw invalidInput(frame, `shadow root ${op.id} has no host element ${op.host}`)
      }
      placed.set(op.id, { kind: 'unwritten' })
      // A root inside a root that is already dropped is part of that loss.
      if (host.kind === 'element') log.note('element-dropped', '#shadow-root')
      continue
    }

    const parent = op.parent === 0 ? 'document' : placed.get(op.parent)
    if (parent === undefined || (parent !== 'document' && parent.kind === 'text')) {
      throw invalidInput(frame, `node ${op.id} comes before its parent ${op.parent}`)
    }
    if (parent !== 'document' && parent.kind === 'unwritten') {
      placed.set(op.id, { kind: 'unwritten' })
      continue
    }
    if (op.op === 'text') {
      if (parent === 'document') {
        throw invalidInput(frame, `text node ${op.id} stands beside the root`)
      }
      parent.source.children.push(op)
      placed.set(op.id, { kind: 'text' })
      continue
    }

    const source: SourceElement = { op, children: [] }
    if (parent === 'document') {
      if (root) throw invalidInput(frame, `a second root element, node ${op.id}`)
      root = source
      placed.set(op.id, { kind: 'element', source, depth: 1 })
    } else {
      const depth = parent.depth + 1
      if (depth > MAX_ELEMENT_DEPTH) {
        throw invalidInput(frame, `nesting deeper than ${MAX_ELEMENT_DEPTH}`)
      }
      parent.source.children.push(source)
      placed.set(op.id, { kind: 'element', source, depth })
    }
  }

  if (root?.op.namespace !== 'html' || root.op.name !== 'html') {
    throw invalidInput(frame, 'the root element is not an html element')
  }
  return root
}

interface Writer {
  parts: string[]
  /** Code units written so far, and the most a frame may write. */
  length: number
  maxLength: number
  /** The counters of the tokens taken in this frame. */
  counters: Set<string>
  log: LossLog
  uses: ResourceUse[]
  context: SerializeContext
}

/** Lone surrogates and NUL become U+FFFD, as a browser reads them. */
function cleanText(text: string): string {
  return text.toWellFormed().replaceAll('\0', '�')
}

const TEXT_ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '\r': '&#13;',
}
const ATTRIBUTE_ESCAPES: Record<string, string> = { ...TEXT_ESCAPES, '"': '&quot;' }

function escapeText(text: string): string {
  return text.replace(/[&<>\r]/g, (character) => TEXT_ESCAPES[character] ?? character)
}

function escapeAttribute(value: string): string {
  return value.replace(/[&"<>\r]/g, (character) => ATTRIBUTE_ESCAPES[character] ?? character)
}

function emit(writer: Writer, text: string): void {
  writer.length += text.length
  if (writer.length > writer.maxLength) {
    throw new PackmeinError(
      'INVALID_INPUT',
      `the frame writes more than ${writer.maxLength} code units`,
    )
  }
  writer.parts.push(text)
}

/** Writes a start tag and returns the element the parser must read from it. */
function openElement(writer: Writer, name: string, attributes: [string, string][]): TreeElement {
  const written = attributes.map(([key, value]) => ` ${key}="${escapeAttribute(value)}"`).join('')
  emit(writer, `<${name}${written}>`)
  return { namespace: 'html', name, attributes, children: [] }
}

function appendElement(
  writer: Writer,
  parent: TreeElement,
  name: string,
  attributes: [string, string][],
): TreeElement {
  const element = openElement(writer, name, attributes)
  parent.children.push(element)
  return element
}

function closeElement(writer: Writer, element: TreeElement): void {
  if (!VOID_ELEMENTS.has(element.name)) emit(writer, `</${element.name}>`)
}

function appendText(writer: Writer, parent: TreeElement, text: string): void {
  if (text === '') return
  // A parser drops one newline right after these start tags, so a text that starts with one needs another.
  const isFirstChild = parent.children.length === 0
  const needsExtraNewline =
    isFirstChild && LEADING_NEWLINE_ELEMENTS.has(parent.name) && text.startsWith('\n')
  emit(writer, (needsExtraNewline ? '\n' : '') + escapeText(text))

  const last = parent.children.at(-1)
  if (typeof last === 'string') {
    parent.children[parent.children.length - 1] = last + text
  } else {
    parent.children.push(text)
  }
}

/**
 * The data address for a resource, or `undefined` after noting why the attribute goes. A kept
 * resource takes the next token and is recorded in `writer.uses`.
 */
function claimResourceAddress(
  writer: Writer,
  elementName: string,
  attributeName: string,
  handle: ResourceHandle,
): string | undefined {
  const allowedTypes = RESOURCE_SLOTS.get(`${elementName} ${attributeName}`)
  if (!allowedTypes) {
    writer.log.note('reference-dropped', attributeName)
    return undefined
  }
  const record = writer.context.resources.get(handle)
  if (record?.status !== 'loaded') {
    writer.log.note('resource-unreadable', handle)
    return undefined
  }
  const declaredType = typeof record.mediaType === 'string' ? record.mediaType : undefined
  const mediaType = (declaredType ?? '').toLowerCase()
  if (!allowedTypes.has(mediaType)) {
    writer.log.note('media-type-refused', declaredType ?? 'none')
    return undefined
  }
  const counter = writer.context.nextToken()
  if (!TOKEN_COUNTER.test(counter)) {
    throw new PackmeinError(
      'INVALID_INPUT',
      `a token counter must be ${COUNTER_WIDTH} characters of 0-9 and a-z`,
    )
  }
  if (writer.counters.has(counter)) {
    throw new PackmeinError('INVALID_INPUT', `the token counter repeated ${counter}`)
  }
  writer.counters.add(counter)
  const token = writer.context.tokenPrefix + counter
  writer.uses.push({ handle, token, mediaType })
  return `data:${mediaType};base64,${token}`
}

function isDroppedAttributeName(name: string): boolean {
  return (
    !ATTRIBUTE_NAME.test(name) ||
    DROPPED_ATTRIBUTE_PREFIXES.some((prefix) => name.startsWith(prefix))
  )
}

/**
 * The value to write, or `undefined` after noting why the attribute goes. It can take a token
 * (through `claimResourceAddress`), so call it once per attribute, and only for one to keep.
 */
function attributeValue(
  writer: Writer,
  elementName: string,
  attribute: Attribute,
): string | undefined {
  const { name, value } = attribute
  if (attribute.namespace !== undefined || isDroppedAttributeName(name)) {
    writer.log.note('attribute-dropped', name)
    return undefined
  }
  if (name === 'style') {
    writer.log.note('style-dropped', 'style attribute')
    return undefined
  }
  if (typeof value !== 'string')
    return claimResourceAddress(writer, elementName, name, value.resource)

  const text = cleanText(value)
  const isKeptLink = name === 'href' && LINK_ELEMENTS.has(elementName) && isKeptLinkAddress(text)
  if (ADDRESS_ATTRIBUTES.has(name) || (name === 'href' && !isKeptLink)) {
    writer.log.note('reference-dropped', name)
    return undefined
  }
  return text
}

function keptAttributes(
  writer: Writer,
  elementName: string,
  attributes: readonly Attribute[],
): [string, string][] {
  const kept: [string, string][] = []
  const keptNames = new Set<string>()
  for (const attribute of attributes) {
    // A parser keeps the first of two attributes with one name. Checked before the value is
    // judged, because judging a resource takes a token.
    if (keptNames.has(attribute.name)) {
      writer.log.note('attribute-dropped', attribute.name)
      continue
    }
    const value = attributeValue(writer, elementName, attribute)
    if (value === undefined) continue
    keptNames.add(attribute.name)
    kept.push([attribute.name, value])
  }
  return kept
}

/** `lossCode: undefined` drops the element without a loss. `lossName` is what the loss lists. */
type ElementFate =
  | { action: 'write'; name: string }
  | { action: 'drop'; lossCode: LossCode | undefined; lossName: string }

function metaFate(op: ElementOp): ElementFate {
  const names = op.attributes.map((attribute) => attribute.name.toLowerCase())
  if (names.includes('http-equiv'))
    return { action: 'drop', lossCode: 'element-dropped', lossName: 'meta' }
  // The scaffold declares the charset, so a page's own declaration needs no loss.
  if (names.includes('charset')) return { action: 'drop', lossCode: undefined, lossName: 'meta' }
  return { action: 'write', name: 'meta' }
}

function judgeElement(op: ElementOp): ElementFate {
  const { name } = op
  if (op.namespace !== 'html')
    return {
      action: 'drop',
      lossCode: 'foreign-content-dropped',
      lossName: `${op.namespace}:${name}`,
    }
  if (!ELEMENT_NAME.test(name))
    return { action: 'drop', lossCode: 'element-dropped', lossName: name }
  if (name === 'style')
    return { action: 'drop', lossCode: 'style-dropped', lossName: 'style element' }
  if (
    SCRIPTING_ELEMENTS.has(name) ||
    HEAD_HAZARD_ELEMENTS.has(name) ||
    EMBEDDING_ELEMENTS.has(name) ||
    FOREIGN_LOOKALIKE_ELEMENTS.has(name)
  ) {
    return { action: 'drop', lossCode: 'element-dropped', lossName: name }
  }
  if (name === 'meta') return metaFate(op)
  return { action: 'write', name: RENAMED_TO_PRE.has(name) ? 'pre' : name }
}

function writeChild(writer: Writer, child: SourceChild, parent: TreeElement): void {
  if (!isElement(child)) {
    appendText(writer, parent, cleanText(child.text))
    return
  }
  if (TEXT_ONLY_ELEMENTS.has(parent.name)) {
    writer.log.note('invalid-nesting-dropped', child.op.name)
    return
  }
  const fate = judgeElement(child.op)
  if (fate.action === 'drop') {
    if (fate.lossCode) writer.log.note(fate.lossCode, fate.lossName)
    return
  }
  const attributes = keptAttributes(writer, fate.name, child.op.attributes)
  const element = appendElement(writer, parent, fate.name, attributes)
  for (const grandchild of child.children) writeChild(writer, grandchild, element)
  closeElement(writer, element)
}

/** Only `lang` and `dir` stay on `html`, and short, so the charset stays in the first 1,024 bytes. */
function rootAttributes(writer: Writer, attributes: readonly Attribute[]): [string, string][] {
  const limits = new Map([
    ['lang', MAX_LANG_LENGTH],
    ['dir', MAX_DIR_LENGTH],
  ])
  const kept: [string, string][] = []
  for (const { name, value, namespace } of attributes) {
    const limit = limits.get(name)
    const isKept =
      namespace === undefined &&
      typeof value === 'string' &&
      limit !== undefined &&
      value.length <= limit &&
      !kept.some(([keptName]) => keptName === name)
    if (isKept) kept.push([name, cleanText(value)])
    else writer.log.note('attribute-dropped', name)
  }
  return kept
}

function writeHead(writer: Writer, html: TreeElement, source: SourceElement | undefined): void {
  const head = appendElement(writer, html, 'head', [])
  // These come first: a file load looks for the charset in its first 1,024 bytes, and the policy
  // must apply before anything of the page.
  appendElement(writer, head, 'meta', [['charset', 'utf-8']])
  appendElement(writer, head, 'meta', [
    ['http-equiv', 'content-security-policy'],
    ['content', POLICY],
  ])
  appendElement(writer, head, 'meta', [
    ['http-equiv', 'x-dns-prefetch-control'],
    ['content', 'off'],
  ])
  // The scaffold's `head` takes no attributes.
  for (const attribute of source?.op.attributes ?? []) {
    writer.log.note('attribute-dropped', attribute.name)
  }
  for (const child of source?.children ?? []) writeChild(writer, child, head)
  closeElement(writer, head)
}

function writeBody(writer: Writer, html: TreeElement, source: SourceElement | undefined): void {
  const attributes = keptAttributes(writer, 'body', source?.op.attributes ?? [])
  const body = appendElement(writer, html, 'body', attributes)
  for (const child of source?.children ?? []) writeChild(writer, child, body)
  closeElement(writer, body)
}

function firstElementNamed(source: SourceElement, name: string): SourceElement | undefined {
  return source.children.find(
    (child): child is SourceElement =>
      isElement(child) && child.op.namespace === 'html' && child.op.name === name,
  )
}

/**
 * Writes anything beside `head` and `body` after the body, on purpose where a parser will not
 * keep it: the tree and the string then disagree and the verifier refuses the capture.
 */
function writeStrays(
  writer: Writer,
  html: TreeElement,
  source: SourceElement,
  head: SourceElement | undefined,
  body: SourceElement | undefined,
): void {
  for (const child of source.children) {
    if (child === head || child === body) continue
    if (!isElement(child) && WHITESPACE_ONLY.test(child.text)) continue
    writeChild(writer, child, html)
  }
}

/**
 * Writes one frame as the skeleton of a document, and the tree a correct parser must read from it.
 * `ignored` holds the stylesheet and state records of the frame, which are not written.
 */
export function serializeFrame(
  frame: FrameRecord,
  ops: readonly NodeOp[],
  context: SerializeContext,
  ignored: readonly (StylesheetRecord | StateRecord)[] = [],
): SerializedFrame {
  if (!TOKEN_PREFIX.test(context.tokenPrefix)) {
    throw new PackmeinError('INVALID_INPUT', 'the token prefix must be letters and digits')
  }
  const log = createLossLog()
  const source = buildSource(frame.frame, ops, log)
  const writer: Writer = {
    parts: [],
    length: 0,
    maxLength: context.maxSkeletonLength ?? DEFAULT_SKELETON_LENGTH,
    counters: new Set(),
    log,
    uses: [],
    context,
  }
  emit(writer, '<!doctype html>')

  if (frame.compatMode === 'quirks') log.note('quirks-mode-changed', 'quirks')
  for (const record of ignored) {
    if (record.kind === 'stylesheet') log.note('style-dropped', 'stylesheet record')
    else log.note('state-dropped', 'state record')
  }

  const html = openElement(writer, 'html', rootAttributes(writer, source.op.attributes))
  const head = firstElementNamed(source, 'head')
  const body = firstElementNamed(source, 'body')
  writeHead(writer, html, head)
  writeBody(writer, html, body)
  writeStrays(writer, html, source, head, body)
  closeElement(writer, html)

  const tree: TreeDocument = { doctypeName: 'html', compatMode: 'standards', extra: [], root: html }
  return { html: writer.parts.join(''), tree, losses: log.losses(), uses: writer.uses }
}
