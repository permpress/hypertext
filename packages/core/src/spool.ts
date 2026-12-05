import { PackmeinError } from './errors.ts'
import type { ResourceHandle } from './records.ts'

/**
 * Where the packer keeps the bytes of resources until it writes them. The packer hands over each
 * chunk, which the spool then owns, and reads a resource back once per use.
 */
export interface Spool {
  /** Chunks of one resource arrive with `index` 0, 1, 2 and so on. */
  write(handle: ResourceHandle, index: number, data: Uint8Array): Promise<void>
  /** The chunks of one resource, in index order, each at most `RECORD_LIMITS.chunkBytes` long and together as many bytes as were written; the packer fails the run otherwise. */
  read(handle: ResourceHandle): AsyncIterable<Uint8Array>
  /** Drops the chunks of one resource. */
  discard(handle: ResourceHandle): Promise<void>
  /** The packer calls it once, whether the run succeeded or not. */
  release(): Promise<void>
}

/**
 * Where the packer writes verified output. It gets each piece only after verification passed. If
 * `write` fails, the packer stops, and what the sink already holds is incomplete: the caller
 * discards it.
 */
export interface Sink {
  write(bytes: Uint8Array): Promise<void>
}

/** Holds every chunk in memory, so it suits small captures and tests. */
export function memorySpool(): Spool {
  const chunksByHandle = new Map<ResourceHandle, Uint8Array[]>()

  return {
    async write(handle, index, data) {
      const chunks = chunksByHandle.get(handle) ?? []
      if (index !== chunks.length) {
        throw new PackmeinError(
          'INVALID_INPUT',
          `chunk ${index} of resource "${handle}" arrived after ${chunks.length} chunks`,
        )
      }
      chunks.push(data)
      chunksByHandle.set(handle, chunks)
    },
    async *read(handle) {
      yield* chunksByHandle.get(handle) ?? []
    },
    async discard(handle) {
      chunksByHandle.delete(handle)
    },
    async release() {
      chunksByHandle.clear()
    },
  }
}
