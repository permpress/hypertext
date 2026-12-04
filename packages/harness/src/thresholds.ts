// The lowest score of each text measure that a page passes with. Both sets of thresholds are
// proposals to calibrate against the noise of measured runs.
import type { ResourceScores, Scores } from './compare.ts'

/** The lowest score that a page passes with, for each measure that a set of scores has. */
export type Thresholds<S> = Record<keyof S, number>

/** Test fixtures are small and fixed, so nothing may be lost, added or moved. */
export const FIXTURE_THRESHOLDS: Thresholds<Scores> = { kept: 1, noExtra: 1, order: 1 }

/** Real pages change between two loads, so a little noise is allowed. */
export const REAL_PAGE_THRESHOLDS: Thresholds<Scores> = { kept: 0.995, noExtra: 0.99, order: 0.98 }

/** Nothing of an image, a font or the style may be lost from a fixture. */
export const FIXTURE_RESOURCE_THRESHOLDS: Thresholds<ResourceScores> = { resources: 1, styles: 1 }

/** At most 1% of the weight of the resources may be missing from a real page; the style is as strict. */
export const REAL_PAGE_RESOURCE_THRESHOLDS: Thresholds<ResourceScores> = {
  resources: 0.99,
  styles: 0.99,
}

/** What each score that is below its threshold says, empty when the text passes. */
export function failedScores<S extends object>(scores: S, thresholds: Thresholds<S>): string[] {
  // Object.keys is typed as strings; the keys of a Thresholds are exactly those of its scores.
  return (Object.keys(thresholds) as (keyof S & string)[])
    .filter((name) => Number(scores[name]) < thresholds[name])
    .map((name) => `${name} is ${scores[name]}, below ${thresholds[name]}`)
}
