import type { Attribute, CaptureItem, NodeOp } from './records.ts'

/**
 * The numbers come from the table of provisional limits in experiment E4 (large-page memory).
 * A test on deployed Workers may change them.
 */
export const RECORD_LIMITS = {
  /** Raw bytes in one resource chunk. */
  chunkBytes: 262_144,
  /** Node operations in one `nodes` record. Our own number, not from E4. */
  opsPerBatch: 1_000,
  /** UTF-16 code units in one text node or one stylesheet segment. */
  textLength: 1_048_576,
  /** UTF-16 code units in one attribute value, `url` or `media` string. */
  attributeLength: 4_194_304,
  /** Elements plus text nodes in one capture. */
  nodes: 100_000,
} as const

function attributeViolation(attribute: Attribute): string | undefined {
  const { value } = attribute
  if (typeof value === 'string' && value.length > RECORD_LIMITS.attributeLength) {
    return `attribute "${attribute.name}" holds ${value.length} code units, over ${RECORD_LIMITS.attributeLength}`
  }
  return undefined
}

function nodeOpViolation(op: NodeOp): string | undefined {
  if (op.op === 'text' && op.text.length > RECORD_LIMITS.textLength) {
    return `text node ${op.id} holds ${op.text.length} code units, over ${RECORD_LIMITS.textLength}`
  }
  if (op.op === 'element') {
    for (const attribute of op.attributes) {
      const violation = attributeViolation(attribute)
      if (violation) return violation
    }
  }
  return undefined
}

function firstViolation<T>(
  values: readonly T[],
  violationOf: (value: T) => string | undefined,
): string | undefined {
  for (const value of values) {
    const violation = violationOf(value)
    if (violation) return violation
  }
  return undefined
}

function urlViolation(url: string): string | undefined {
  return url.length > RECORD_LIMITS.attributeLength
    ? `url holds ${url.length} code units, over ${RECORD_LIMITS.attributeLength}`
    : undefined
}

/**
 * Says why an item breaks `RECORD_LIMITS`, or returns `undefined` when it is within them. A
 * stylesheet split into many segments passes: a packer also sums the text of each stylesheet.
 */
export function boundsViolation(item: CaptureItem): string | undefined {
  switch (item.kind) {
    case 'chunk':
      return item.data.length > RECORD_LIMITS.chunkBytes
        ? `chunk ${item.index} of resource "${item.handle}" holds ${item.data.length} bytes, over ${RECORD_LIMITS.chunkBytes}`
        : undefined
    case 'nodes':
      return item.ops.length > RECORD_LIMITS.opsPerBatch
        ? `nodes record of frame ${item.frame} holds ${item.ops.length} operations, over ${RECORD_LIMITS.opsPerBatch}`
        : firstViolation(item.ops, nodeOpViolation)
    case 'stylesheet': {
      const segmentViolation = firstViolation(item.segments, (segment) =>
        typeof segment === 'string' && segment.length > RECORD_LIMITS.textLength
          ? `stylesheet segment holds ${segment.length} code units, over ${RECORD_LIMITS.textLength}`
          : undefined,
      )
      return (
        segmentViolation ??
        (item.media !== undefined && item.media.length > RECORD_LIMITS.attributeLength
          ? `media holds ${item.media.length} code units, over ${RECORD_LIMITS.attributeLength}`
          : undefined)
      )
    }
    case 'frame':
    case 'resource':
      return urlViolation(item.url)
    case 'state':
      return undefined
    default: {
      // A new item kind fails to compile until it gets a branch above.
      const unhandled: never = item
      return unhandled
    }
  }
}
