import {
  type GettersSource,
  type Loss,
  PackmeinError,
  RECORD_LIMITS,
  type ReportFlag,
} from '@packmein/core'
import { compareWithFrame, type FrameVerdict } from './frame-check.ts'
import { type SavedGetters, saveGetters } from './getters.ts'
import { readTree, type WalkOptions, type WalkResult } from './walk.ts'

/**
 * Where the install script runs. `new-document` is the page's own world at document start,
 * `isolated-world` an isolated world at document start, and `late` any time after page scripts ran.
 */
export type InstallMode = 'new-document' | 'isolated-world' | 'late'

export interface Installed {
  readonly mode: InstallMode
  readonly saved: SavedGetters
  readonly getters: GettersSource
  readonly flags: readonly ReportFlag[]
  /** Holds `getters-replaced` when a late check found a replacement. */
  readonly losses: readonly Loss[]
  /**
   * `walk` as it was at document start, with these getters. A hook that the install script
   * defined carries it, so that a page that replaces a built-in later cannot change the code that
   * reads the page; the copy that a later script brings in its own bundle cannot promise that.
   */
  readonly walk?: (document: Document, options?: WalkOptions) => WalkResult
}

const REPLACED_NOTE =
  'A JavaScript function stands where a native getter was, which a harmless library can also cause.'
const DIFFERS_NOTE =
  'The page read through its own getters differs from a read through a fresh frame, so a getter may have been replaced.'

function early(mode: 'new-document' | 'isolated-world', saved: SavedGetters): Installed {
  return {
    mode,
    saved,
    getters: mode === 'isolated-world' ? 'isolated' : 'early',
    flags: [],
    losses: [],
  }
}

/** `names` joined by commas; no array method, because a late page may have replaced them. */
function listed(names: readonly string[]): string {
  let text = ''
  for (let at = 0; at < names.length; at++) text += `${at > 0 ? ', ' : ''}${names[at]}`
  return text
}

/** The late checks of E10's option (c): the look of each saved function, then the frame comparison. */
function late(document: Document, saved: SavedGetters, suspects: readonly string[]): Installed {
  let verdict: FrameVerdict | undefined
  try {
    const pageRead = readTree(document, saved, RECORD_LIMITS.nodes)
    verdict = compareWithFrame(document, saved, pageRead, RECORD_LIMITS.nodes)
  } catch {
    // A page that cannot be read fails in `walk` with its own message.
  }
  const differs = verdict === 'differs'
  const flagged = suspects.length > 0 || differs
  const flags: ReportFlag[] = []
  if (verdict === 'unavailable') saved.append(flags, 'frame-unavailable')
  const losses: Loss[] = []
  if (flagged) {
    const frameName = differs ? `${suspects.length > 0 ? ', ' : ''}differs-from-frame` : ''
    const detail = `${listed(suspects)}${frameName}. ${suspects.length > 0 ? REPLACED_NOTE : DIFFERS_NOTE}`
    saved.append(losses, { code: 'getters-replaced', detail })
  }
  return {
    mode: 'late',
    saved,
    getters: flagged ? 'late-flagged' : 'late-unflagged',
    flags,
    losses,
  }
}

/**
 * Saves the DOM getters and says how far they can be trusted. Run it at document start, before
 * page scripts (`new-document`, or `isolated-world` in an isolated world), or later (`late`), in
 * which case it also runs the checks that can find a replaced getter. Nothing runs on import.
 * Throws `INVALID_INPUT` when the page lacks a getter that the walker needs.
 */
export function install(mode: InstallMode, document: Document): Installed {
  const { saved, suspects, missing } = saveGetters()
  if (missing.length > 0) {
    throw new PackmeinError('INVALID_INPUT', `the page lacks DOM getters: ${listed(missing)}`)
  }
  return mode === 'late' ? late(document, saved, suspects) : early(mode, saved)
}
