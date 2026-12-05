import { PackmeinError } from './errors.ts'
import { boundsViolation, RECORD_LIMITS } from './limits.ts'
import type { LossLog } from './losses.ts'
import type { Attribute, ElementOp, FrameId, NodeId, NodeOp, TextOp } from './records.ts'
import { MAX_ELEMENT_DEPTH } from './rules.ts'

export function invalidInput(frame: FrameId, message: string): PackmeinError {
  return new PackmeinError('INVALID_INPUT', `frame ${frame}: ${message}`)
}

export interface SourceElement {
  op: ElementOp
  children: SourceChild[]
}
export type SourceChild = SourceElement | TextOp

export function isElement(child: SourceChild): child is SourceElement {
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
export function buildSource(frame: FrameId, rawOps: unknown, log: LossLog): SourceElement {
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
