// Scores the text of a saved file against the text of the live page it was saved from.

export interface Scores {
  /** The share of the reference's words that the saved text still has. */
  kept: number
  /** The share of the saved text's words that the reference has: 1 when nothing was added. */
  extra: number
  /** The share of the words that both have that stay in the same order. */
  order: number
}

const wordsOf = (texts: readonly string[]): string[] =>
  texts.flatMap((text) => text.split(/\s+/)).filter((word) => word !== '')

/** How many times each word occurs. */
function countWords(words: readonly string[]): Map<string, number> {
  const counts = new Map<string, number>()
  for (const word of words) counts.set(word, (counts.get(word) ?? 0) + 1)
  return counts
}

/** The words that both lists have, counting a word as often as the lesser list holds it. */
function sharedWords(reference: readonly string[], saved: readonly string[]): number {
  const inSaved = countWords(saved)
  let shared = 0
  for (const [word, count] of countWords(reference))
    shared += Math.min(count, inSaved.get(word) ?? 0)
  return shared
}

/** The length of the longest run of words that both lists hold in the same order. */
function longestCommonRun(reference: readonly string[], saved: readonly string[]): number {
  let before = new Array<number>(saved.length + 1).fill(0)
  for (const word of reference) {
    const row = [0]
    for (const [at, other] of saved.entries())
      row.push(word === other ? (before[at] ?? 0) + 1 : Math.max(before[at + 1] ?? 0, row[at] ?? 0))
    before = row
  }
  return before[saved.length] ?? 0
}

const share = (part: number, whole: number): number => (whole === 0 ? 1 : part / whole)

/**
 * Compares the texts that `readLiveText` and `readSavedText` return, word by word. A text that is
 * empty on both sides scores 1 on every measure, and a saved text that has no word of the reference
 * scores 0 on order.
 */
export function compare(reference: readonly string[], saved: readonly string[]): Scores {
  const [referenceWords, savedWords] = [wordsOf(reference), wordsOf(saved)]
  const shared = sharedWords(referenceWords, savedWords)
  const inOrder = longestCommonRun(referenceWords, savedWords)
  return {
    kept: share(shared, referenceWords.length),
    extra: share(shared, savedWords.length),
    order: shared === 0 ? share(0, referenceWords.length) : inOrder / shared,
  }
}
