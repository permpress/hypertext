import type { AbortSignalLike } from './options.ts'
import type { CaptureItem, FrameId } from './records.ts'

export interface ResourceRequest {
  url: string
  frame: FrameId
  kind: 'image' | 'font' | 'media' | 'stylesheet' | 'other'
}

export type FetchResource = (
  request: ResourceRequest,
  signal?: AbortSignalLike,
) => AsyncIterable<CaptureItem>

export type CaptureFrame = (
  request: { frame: FrameId; url: string },
  signal?: AbortSignalLike,
) => AsyncIterable<CaptureItem>

/** The hooks that need no DOM type; the others live in `@packmein/browser`. */
export interface CaptureHooks {
  fetchResource?: FetchResource
  captureFrame?: CaptureFrame
}
