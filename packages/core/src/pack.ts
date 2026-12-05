import { encodeUtf8 } from './bytes.ts'
import { PackmeinError } from './errors.ts'
import { DEFAULT_FRAME_DEPTH } from './limits.ts'
import type { CaptureOptions } from './options.ts'
import type { CaptureItem, ResourceHandle, ResourceRecord } from './records.ts'
import type { Loss, Report, ReportResource, ResourceOutcome } from './report.ts'
import {
  chooseTokenPrefix,
  createTokenCounter,
  type SerializedFrame,
  serializeFrame,
} from './serialize.ts'
import { checkTokens, writeSkeleton } from './skeleton.ts'
import { memorySpool, type Sink, type Spool } from './spool.ts'
import { type Capture, type PackLimits, readCapture, readLimits } from './stream.ts'
import type { Verifier } from './tree.ts'

export interface PackOptions {
  verify: Verifier
  /** Gets output only after verification passed. If it fails, discard what it holds. */
  sink: Sink
  /** `memorySpool()` if left out. */
  spool?: Spool
  /** For `Report.route`, such as `'page'`. */
  route: string
  /** For `Report.version`: the caller's package version. */
  version: string
  /** Losses found before packing, such as by the walker; added to the report. */
  losses?: readonly Loss[]
  url?: string
  finalUrl?: string
  /** Only `limits` and `signal` are read. */
  options?: CaptureOptions
  /** For tests. */
  now?: () => Date
  /** For tests: where the token nonce comes from, as in `chooseTokenPrefix`. */
  randomHex?: (bytes: number) => string
}

function abortIfSignalled(options: CaptureOptions | undefined): () => void {
  let signal: CaptureOptions['signal']
  try {
    signal = options?.signal
  } catch (cause) {
    throw new PackmeinError('INVALID_INPUT', 'the options cannot be read', { cause })
  }
  return () => {
    let isAborted: boolean
    try {
      isAborted = signal?.aborted === true
    } catch (cause) {
      throw new PackmeinError('INVALID_INPUT', 'the signal cannot be read', { cause })
    }
    if (isAborted) throw new PackmeinError('ABORTED', 'the capture was aborted')
  }
}

/** Every string that can reach the skeleton, for the token prefix to avoid. */
function* capturedStrings(capture: Capture): Iterable<string> {
  for (const { frame, ops } of capture.frames.values()) {
    yield frame.url
    for (const op of ops) {
      if (op.op === 'text') yield op.text
      if (op.op !== 'element') continue
      yield op.name
      for (const attribute of op.attributes) {
        yield attribute.name
        if (typeof attribute.value === 'string') yield attribute.value
      }
    }
  }
  for (const { record } of capture.resources.values()) {
    yield record.url
    if (record.mediaType !== undefined) yield record.mediaType
  }
}

/** The resource records, noting which ones the serializer looked up: those are the resources some attribute used. */
class AskedResources extends Map<ResourceHandle, ResourceRecord> {
  readonly asked = new Set<ResourceHandle>()

  override get(handle: ResourceHandle): ResourceRecord | undefined {
    this.asked.add(handle)
    return super.get(handle)
  }
}

interface Skeleton {
  serialized: SerializedFrame
  tokenPrefix: string
  /** Handles that some attribute asked for. */
  asked: ReadonlySet<ResourceHandle>
}

function serializeTop(
  capture: Capture,
  limits: PackLimits,
  randomHex?: PackOptions['randomHex'],
): Skeleton {
  const tokenPrefix = chooseTokenPrefix(capturedStrings(capture), randomHex)
  const resources = new AskedResources()
  for (const [handle, entry] of capture.resources) resources.set(handle, entry.record)
  const top = capture.frames.get(0)
  if (!top) throw new PackmeinError('INVALID_INPUT', 'the stream has no top frame')
  const serialized = serializeFrame(
    top.frame,
    top.ops,
    {
      resources,
      tokenPrefix,
      nextToken: createTokenCounter(),
      frames: capture.frames,
      frameDepth: limits.frameDepth ?? DEFAULT_FRAME_DEPTH,
    },
    top.ignored,
  )
  return { serialized, tokenPrefix, asked: resources.asked }
}

const MAX_REASON_LENGTH = 300

function shown(value: unknown): string {
  return String(value).slice(0, MAX_REASON_LENGTH)
}

/** Why the verifier refused, or `undefined` when it accepted. Anything but `ok: true` is a refusal. */
async function refusalOf(verify: Verifier, skeleton: SerializedFrame): Promise<string | undefined> {
  try {
    const result = await verify(encodeUtf8(skeleton.html), skeleton.tree)
    if (result.ok === true) return undefined
    return `${shown(result.reason)} at ${shown(result.path)}: ${shown(result.detail)}`
  } catch (cause) {
    throw new PackmeinError('UNSAFE_OUTPUT', `the verifier failed: ${shown(cause)}`, { cause })
  }
}

async function verifySkeleton(verify: Verifier, skeleton: SerializedFrame): Promise<void> {
  const refusal = await refusalOf(verify, skeleton)
  if (refusal !== undefined) throw new PackmeinError('UNSAFE_OUTPUT', `output refused: ${refusal}`)
}

function reportedResources(capture: Capture, skeleton: Skeleton): ReportResource[] {
  const embedded = new Set(skeleton.serialized.uses.map((use) => use.handle))
  const listed: ReportResource[] = []
  for (const handle of skeleton.asked) {
    const entry = capture.resources.get(handle)
    if (!entry) continue
    const { record } = entry
    const outcome: ResourceOutcome | undefined = embedded.has(handle)
      ? 'embedded'
      : record.status === 'loaded'
        ? undefined
        : record.status
    if (outcome === undefined) continue
    const resource: ReportResource = { url: record.url, outcome }
    if (record.bytes !== undefined) resource.bytes = record.bytes
    if (record.sha256 !== undefined) resource.sha256 = record.sha256
    if (record.via !== undefined) resource.via = record.via
    listed.push(resource)
  }
  return listed
}

function copiedLosses(losses: readonly Loss[] | undefined): Loss[] {
  return (losses ?? []).map(({ code, detail }) => ({ code: shown(code), detail: shown(detail) }))
}

async function discardUnused(capture: Capture, skeleton: Skeleton, spool: Spool): Promise<void> {
  const embedded = new Set(skeleton.serialized.uses.map((use) => use.handle))
  for (const [handle, entry] of capture.resources) {
    if (entry.record.status === 'loaded' && !embedded.has(handle)) await spool.discard(handle)
  }
}

function buildReport(setup: PackOptions, capture: Capture, skeleton: Skeleton): Report {
  const resources = reportedResources(capture, skeleton)
  const losses = [...copiedLosses(setup.losses), ...skeleton.serialized.losses]
  const isComplete =
    losses.length === 0 && resources.every((resource) => resource.outcome === 'embedded')
  const report: Report = {
    status: isComplete ? 'complete' : 'partial',
    route: setup.route,
    stopReason: 'finished',
    capturedAt: (setup.now ?? (() => new Date()))().toISOString(),
    version: setup.version,
    resources,
    losses,
  }
  if (setup.url !== undefined) report.url = setup.url
  if (setup.finalUrl !== undefined) report.finalUrl = setup.finalUrl
  return report
}

async function packThroughSpool(
  items: AsyncIterable<CaptureItem> | Iterable<CaptureItem>,
  setup: PackOptions,
  spool: Spool,
): Promise<Report> {
  const checkAbort = abortIfSignalled(setup.options)
  const limits = readLimits(setup.options)
  checkAbort()
  const capture = await readCapture(items, { spool, limits, checkAbort })
  const skeleton = serializeTop(capture, limits, setup.randomHex)
  const { html, uses } = skeleton.serialized
  const sites = checkTokens(html, skeleton.tokenPrefix, uses)
  await discardUnused(capture, skeleton, spool)
  checkAbort()
  await verifySkeleton(setup.verify, skeleton.serialized)
  checkAbort()
  const bytesOf = (handle: ResourceHandle) => capture.resources.get(handle)?.bytes ?? 0
  await writeSkeleton({ sink: setup.sink, spool, bytesOf, checkAbort }, html, sites)
  return buildReport(setup, capture, skeleton)
}

/** After a failure the release error would hide the failure, so it is dropped. */
async function releaseAfterFailure(spool: Spool): Promise<void> {
  try {
    await spool.release()
  } catch {
    // The run already failed; its error is the one the caller needs.
  }
}

/**
 * Turns a stream of capture items into output bytes and a report. It keeps resource bytes in a
 * spool, serializes the top frame as a skeleton whose binary data are tokens, checks the tokens,
 * has the verifier judge the skeleton, and only then writes it to the sink with each token
 * replaced by base64. Any failure, including an abort or a sink error, rejects: if the sink was
 * already written, what it holds is incomplete and the caller discards it.
 */
export async function pack(
  items: AsyncIterable<CaptureItem> | Iterable<CaptureItem>,
  setup: PackOptions,
): Promise<Report> {
  const spool = setup.spool ?? memorySpool()
  let report: Report
  try {
    report = await packThroughSpool(items, setup, spool)
  } catch (error) {
    await releaseAfterFailure(spool)
    throw error
  }
  await spool.release()
  return report
}
