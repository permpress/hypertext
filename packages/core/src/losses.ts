import { LOSS_CODES, type Loss } from './report.ts'

export type LossCode = (typeof LOSS_CODES)[number]

/**
 * Whether a loss means the file lacks something the page showed. Such a loss makes a report
 * `partial`; the others only inform, and the report can stay `complete`. The record is typed on
 * `LOSS_CODES`, so a code added without a line here fails to compile.
 *
 * | Code | Drops content | Why |
 * |---|---|---|
 * | `frame-unreadable` | yes | the frame's document is replaced by an empty one |
 * | `resource-unreadable` | yes | a resource that failed, was blocked or was oversized is missing |
 * | `element-dropped` | yes | an element and what it holds are gone |
 * | `attribute-dropped` | yes | an attribute is gone |
 * | `reference-dropped` | yes | an address the file does not keep, so an image or link is gone |
 * | `media-type-refused` | yes | a resource of a type its slot does not take is missing |
 * | `foreign-content-dropped` | yes | SVG and MathML are not written |
 * | `invalid-nesting-dropped` | yes | a node that HTML cannot hold is gone |
 * | `style-dropped` | no | CSS is dropped by design until the styles step (D24) |
 * | `state-dropped` | no | live state is not saved, as the options say (`formText` off) |
 * | `quirks-mode-changed` | no | the file is written in standards mode, which the report notes |
 * | `nesting-repaired` | no | a repair keeps every text node, in order, and the structure the parser reads |
 */
export const LOSS_DROPS_CONTENT: Readonly<Record<LossCode, boolean>> = {
  'frame-unreadable': true,
  'resource-unreadable': true,
  'element-dropped': true,
  'attribute-dropped': true,
  'reference-dropped': true,
  'style-dropped': false,
  'state-dropped': false,
  'foreign-content-dropped': true,
  'media-type-refused': true,
  'invalid-nesting-dropped': true,
  'nesting-repaired': false,
  'quirks-mode-changed': false,
}

function isKnownCode(code: string): code is LossCode {
  return (LOSS_CODES as readonly string[]).includes(code)
}

/** A code that is not in `LOSS_CODES`, such as one a route adds, is assumed to drop content: nothing says otherwise. */
export function dropsContent(loss: Loss): boolean {
  return !isKnownCode(loss.code) || LOSS_DROPS_CONTENT[loss.code]
}

const MAX_NAMES_LISTED = 20
const MAX_NAME_LENGTH = 40

/** A name comes from the page, so it is shortened and stripped of anything a log could misread. */
function printable(name: string): string {
  return name.slice(0, MAX_NAME_LENGTH).replace(/[^\x20-\x7e]/g, '?')
}

function detailOf(counts: Map<string, number>): string {
  const entries = [...counts].map(([name, count]) => `${name} (${count})`)
  const listed = entries.slice(0, MAX_NAMES_LISTED).join(', ')
  const unlisted = entries.length - MAX_NAMES_LISTED
  return unlisted > 0 ? `${listed}, and ${unlisted} more` : listed
}

export interface LossLog {
  note: (code: LossCode, name: string) => void
  /** One loss per code, in the order each code first appeared. */
  losses: () => Loss[]
}

export function createLossLog(): LossLog {
  const countsByCode = new Map<LossCode, Map<string, number>>()

  return {
    note(code, name) {
      const counts = countsByCode.get(code) ?? new Map<string, number>()
      const shown = printable(name)
      counts.set(shown, (counts.get(shown) ?? 0) + 1)
      countsByCode.set(code, counts)
    },
    losses() {
      return [...countsByCode].map(([code, counts]) => ({ code, detail: detailOf(counts) }))
    },
  }
}
