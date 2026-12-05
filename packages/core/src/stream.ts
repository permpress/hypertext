import { PackmeinError } from './errors.ts'
import { copyItem } from './items.ts'
import { RECORD_LIMITS } from './limits.ts'
import type { CaptureOptions } from './options.ts'
import type {
  CaptureItem,
  FrameId,
  FrameRecord,
  NodeOp,
  ResourceChunk,
  ResourceHandle,
  ResourceRecord,
  StateRecord,
  StylesheetRecord,
} from './records.ts'
import { isRecordObject } from './source.ts'
import type { Spool } from './spool.ts'

/** The limits of one call. `undefined` means the limit has no default and nothing is checked. */
export interface PackLimits {
  resourceBytes: number | undefined
  totalBytes: number | undefined
  nodes: number
  frameDepth: number | undefined
}

function refuse(message: string): never {
  throw new PackmeinError('INVALID_INPUT', message)
}

function limitOf(value: unknown, name: string): number | undefined {
  if (value === undefined) return undefined
  if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) return value
  return refuse(`limits.${name} is not a non-negative integer`)
}

/** Reads each option once: the options may come from a page, so a getter that throws is a refusal. */
export function readLimits(options: CaptureOptions | undefined): PackLimits {
  try {
    const raw: unknown = options?.limits
    if (raw !== undefined && !isRecordObject(raw)) refuse('limits is not an object')
    const { resourceBytes, totalBytes, nodes, frameDepth } = raw ?? {}
    return {
      resourceBytes: limitOf(resourceBytes, 'resourceBytes'),
      totalBytes: limitOf(totalBytes, 'totalBytes'),
      nodes: limitOf(nodes, 'nodes') ?? RECORD_LIMITS.nodes,
      frameDepth: limitOf(frameDepth, 'frameDepth'),
    }
  } catch (cause) {
    if (cause instanceof PackmeinError) throw cause
    throw new PackmeinError('INVALID_INPUT', 'the options cannot be read', { cause })
  }
}

/** What a stream says about one frame; assignable to the serializer's `FrameInput`. */
interface FrameState {
  frame: FrameRecord
  ops: NodeOp[]
  ignored: (StylesheetRecord | StateRecord)[]
}

interface ResourceEntry {
  /** A copy; `status` changes when a limit or a wrong size makes the resource unusable. */
  record: ResourceRecord
  /** Raw bytes counted from the chunks, whether they were kept or not. */
  bytes: number
  expectsChunks: boolean
  nextIndex: number
  sealed: boolean
}

export interface Capture {
  frames: Map<FrameId, FrameState>
  resources: Map<ResourceHandle, ResourceEntry>
}

export interface ReaderEnvironment {
  spool: Spool
  limits: PackLimits
  /** Throws `ABORTED` once the caller's signal has aborted. */
  checkAbort: () => void
}

const TOP_FRAME: FrameId = 0

/**
 * Checks the order and the limits of a stream while it is read, and sends the bytes of resources
 * straight to the spool. The reader keeps counts, never the bytes.
 */
function createReader(environment: ReaderEnvironment) {
  const { spool, limits } = environment
  const capture: Capture = { frames: new Map(), resources: new Map() }
  let nodeCount = 0
  /** Frames, resources, shadow roots and records that are not written: a ceiling, so that none can pile up. */
  let otherCount = 0
  /** Bytes in the spool now. */
  let keptBytes = 0

  function countOthers(count: number): void {
    otherCount += count
    if (otherCount > RECORD_LIMITS.nodes) {
      refuse(
        `more than ${RECORD_LIMITS.nodes} frames, resources, shadow roots and unwritten records`,
      )
    }
  }

  function frameOf(id: FrameId): FrameState {
    return capture.frames.get(id) ?? refuse(`a record names frame ${id}, which has no frame record`)
  }

  function acceptFrame(record: FrameRecord): void {
    if (capture.frames.has(record.frame)) refuse(`frame ${record.frame} has two frame records`)
    countOthers(1)
    capture.frames.set(record.frame, { frame: record, ops: [], ignored: [] })
  }

  function acceptNodes(frame: FrameState, ops: NodeOp[]): void {
    for (const op of ops) {
      if (op.op === 'shadow') {
        countOthers(1)
      } else {
        nodeCount += 1
      }
    }
    if (nodeCount > limits.nodes) {
      refuse(`more than ${limits.nodes} element and text operations (limits.nodes)`)
    }
    for (const op of ops) frame.ops.push(op)
  }

  function acceptResource(record: ResourceRecord): void {
    if (capture.resources.has(record.handle)) refuse(`resource "${record.handle}" has two records`)
    countOthers(1)
    const expectsChunks = record.status === 'loaded'
    capture.resources.set(record.handle, {
      record,
      bytes: 0,
      expectsChunks,
      nextIndex: 0,
      sealed: !expectsChunks,
    })
  }

  function exceedsLimits(entry: ResourceEntry, chunkLength: number): boolean {
    const { resourceBytes, totalBytes } = limits
    const tooBig = resourceBytes !== undefined && entry.bytes > resourceBytes
    const tooMuch = totalBytes !== undefined && keptBytes + chunkLength > totalBytes
    return tooBig || tooMuch
  }

  async function markOversized(entry: ResourceEntry, chunkLength: number): Promise<void> {
    keptBytes -= entry.bytes - chunkLength
    entry.record.status = 'oversized'
    await spool.discard(entry.record.handle)
  }

  async function acceptChunk(chunk: ResourceChunk): Promise<void> {
    const entry = capture.resources.get(chunk.handle)
    if (!entry) refuse(`chunk ${chunk.index} comes before the record of resource "${chunk.handle}"`)
    if (!entry.expectsChunks) refuse(`resource "${chunk.handle}" is not loaded and has no chunks`)
    if (entry.sealed)
      refuse(`chunk ${chunk.index} of resource "${chunk.handle}" follows its last chunk`)
    if (chunk.index !== entry.nextIndex) {
      refuse(`resource "${chunk.handle}" has chunk ${chunk.index}, expected ${entry.nextIndex}`)
    }
    entry.nextIndex += 1
    entry.bytes += chunk.data.length
    entry.sealed = chunk.last
    if (entry.record.status !== 'loaded') return
    if (exceedsLimits(entry, chunk.data.length)) {
      await markOversized(entry, chunk.data.length)
      return
    }
    keptBytes += chunk.data.length
    await spool.write(chunk.handle, chunk.index, chunk.data)
  }

  async function accept(item: CaptureItem): Promise<void> {
    switch (item.kind) {
      case 'frame':
        return acceptFrame(item)
      case 'nodes':
        return acceptNodes(frameOf(item.frame), item.ops)
      case 'stylesheet':
      case 'state':
        countOthers(1)
        frameOf(item.frame).ignored.push(item)
        return
      case 'resource':
        return acceptResource(item)
      case 'chunk':
        return acceptChunk(item)
    }
  }

  /** A loaded resource whose chunk bytes differ from its header is as unusable as one that failed. */
  async function failOnWrongSize(entry: ResourceEntry): Promise<void> {
    const { record } = entry
    if (record.status !== 'loaded' || record.bytes === undefined || record.bytes === entry.bytes)
      return
    record.status = 'failed'
    await spool.discard(record.handle)
  }

  async function finish(): Promise<Capture> {
    if (!capture.frames.has(TOP_FRAME))
      refuse('the stream has no frame record for the top frame, 0')
    for (const entry of capture.resources.values()) {
      if (!entry.sealed) refuse(`the stream ends inside resource "${entry.record.handle}"`)
      await failOnWrongSize(entry)
    }
    return capture
  }

  return { accept, finish }
}

/** Reads a whole stream into a `Capture`, with resource bytes in the spool. */
export async function readCapture(
  items: AsyncIterable<CaptureItem> | Iterable<CaptureItem>,
  environment: ReaderEnvironment,
): Promise<Capture> {
  const reader = createReader(environment)
  for await (const raw of items) {
    environment.checkAbort()
    await reader.accept(copyItem(raw))
  }
  environment.checkAbort()
  return reader.finish()
}
