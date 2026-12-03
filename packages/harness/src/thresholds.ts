// The lowest score of each text measure that a page passes with. Both sets of thresholds are
// proposals to calibrate against the noise of measured runs.
import type { Scores } from './compare.ts'

export type Thresholds = Record<keyof Scores, number>

/** Test fixtures are small and fixed, so nothing may be lost, added or moved. */
export const FIXTURE_THRESHOLDS: Thresholds = { kept: 1, noExtra: 1, order: 1 }

/** Real pages change between two loads, so a little noise is allowed. */
export const REAL_PAGE_THRESHOLDS: Thresholds = { kept: 0.995, noExtra: 0.99, order: 0.98 }

/** What each score that is below its threshold says, empty when the text passes. */
export function failedScores(scores: Scores, thresholds: Thresholds): string[] {
  // Object.keys is typed as strings; the keys of a Thresholds are exactly those of Scores.
  return (Object.keys(thresholds) as (keyof Scores)[])
    .filter((name) => scores[name] < thresholds[name])
    .map((name) => `${name} is ${scores[name]}, below ${thresholds[name]}`)
}
