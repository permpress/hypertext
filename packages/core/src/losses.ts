import type { LOSS_CODES, Loss } from './report.ts'

export type LossCode = (typeof LOSS_CODES)[number]

const MAX_NAMES_LISTED = 20
const MAX_NAME_LENGTH = 40

/** A name comes from the page, so it is shortened and stripped of anything a log could misread. */
function printable(name: string): string {
  return name.slice(0, MAX_NAME_LENGTH).replace(/[^\x20-\x7e]/g, '?')
}

export interface LossLog {
  note: (code: LossCode, name: string) => void
  /** One loss per code, in the order each code first appeared. */
  losses: () => Loss[]
}

export function createLossLog(): LossLog {
  const countsByCode = new Map<LossCode, Map<string, number>>()

  function detailOf(counts: Map<string, number>): string {
    const entries = [...counts].map(([name, count]) => `${name} (${count})`)
    const listed = entries.slice(0, MAX_NAMES_LISTED).join(', ')
    const unlisted = entries.length - MAX_NAMES_LISTED
    return unlisted > 0 ? `${listed}, and ${unlisted} more` : listed
  }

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
