// Runs records through `pack` with the Chrome verifier and keeps what happened, for the cases to judge.
import { parseTree } from '@packmein/browser'
import {
  type CaptureItem,
  PackmeinError,
  type PackOptions,
  pack,
  type Report,
  type Sink,
  type TreeDocument,
  type VerifyResult,
} from '@packmein/core'
import { type ChromeSession, chromeVerify } from '../src/in-chrome.ts'

export interface Outcome {
  /** The released file; `undefined` when the packer refused. */
  bytes?: Uint8Array
  report?: Report
  error?: PackmeinError
  /** How often the packer asked the verifier: never, when an earlier check stopped it. */
  asked: number
  /** The verifier's answers, in order; none when it threw instead of answering. */
  verdicts: VerifyResult[]
  /** Bytes the sink received: nothing at all after a refusal. */
  written: number
}

export async function runPack(
  session: ChromeSession,
  items: CaptureItem[],
  extra: Partial<PackOptions> = {},
): Promise<Outcome> {
  const verifier = chromeVerify(session)
  const verdicts: VerifyResult[] = []
  const parts: Uint8Array[] = []
  const sink: Sink = {
    async write(bytes) {
      parts.push(bytes)
    },
  }
  const outcome: Outcome = { asked: 0, verdicts, written: 0 }
  try {
    outcome.report = await pack(items, {
      verify: async (bytes, intended) => {
        outcome.asked += 1
        const verdict = await verifier(bytes, intended)
        verdicts.push(verdict)
        return verdict
      },
      sink,
      route: 'test',
      version: '0',
      ...extra,
    })
    outcome.bytes = Buffer.concat(parts)
  } catch (error) {
    if (!(error instanceof PackmeinError)) throw error
    outcome.error = error
  }
  outcome.written = parts.reduce((total, part) => total + part.length, 0)
  return outcome
}

/** What the packer hands its verifier for `items`: the skeleton's bytes and the tree it should parse to. */
export interface Skeleton {
  html: string
  bytes: Uint8Array
  tree: TreeDocument
}

export async function skeletonOf(
  items: CaptureItem[],
  extra: Partial<PackOptions> = {},
): Promise<Skeleton> {
  let skeleton: Skeleton | undefined
  const refuse: PackOptions['verify'] = async (bytes, tree) => {
    skeleton = { html: new TextDecoder().decode(bytes), bytes, tree }
    return { ok: false, reason: 'mismatch', path: '#document', detail: 'only reading the skeleton' }
  }
  const sink: Sink = { write: async () => undefined }
  await pack(items, { verify: refuse, sink, route: 'test', version: '0', ...extra }).catch(
    () => undefined,
  )
  if (!skeleton) throw new Error('the packer never reached its verifier')
  return skeleton
}

/** What Chrome's `DOMParser` reads from `html`: an intended tree that lists the markup as written. */
export async function readTree(session: ChromeSession, html: string): Promise<TreeDocument> {
  const call = `(${parseTree})(${JSON.stringify(html)}, 8)`
  return (await session.evaluate(call)) as TreeDocument
}
