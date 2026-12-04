// Scores a saved file against the live page it was saved from: its text, and its images, fonts and
// style.

import type { PageBox } from './boxes.ts'
import type { Pixels } from './png.ts'
import type { PageResources } from './resources.ts'

export interface Scores {
  /** The share of the reference's words that the saved text still has. */
  kept: number
  /** The share of the saved text's words that the reference has: 1 when no text was added. */
  noExtra: number
  /** The share of the words that both have that stay in the same order. */
  order: number
}

function wordsOf(texts: readonly string[]): string[] {
  return texts.flatMap((text) => text.split(/\s+/)).filter((word) => word !== '')
}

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

/**
 * The most words that both lists hold in the same order, though not necessarily next to each other:
 * the longest common subsequence.
 */
function wordsInSharedOrder(reference: readonly string[], saved: readonly string[]): number {
  // Words that both lists start or end with are in order already; a saved file that is nearly the
  // page leaves little to work out between them, which keeps the table small.
  let start = 0
  while (start < reference.length && reference[start] === saved[start]) start += 1
  let end = 0
  while (
    end < reference.length - start &&
    end < saved.length - start &&
    reference[reference.length - 1 - end] === saved[saved.length - 1 - end]
  )
    end += 1
  const [middleOfReference, middleOfSaved] = [
    reference.slice(start, reference.length - end),
    saved.slice(start, saved.length - end),
  ]
  return start + end + commonSubsequenceLength(middleOfReference, middleOfSaved)
}

function commonSubsequenceLength(reference: readonly string[], saved: readonly string[]): number {
  // Each row counts, for the reference words so far, the best order up to each saved word.
  let previousRow = new Array<number>(saved.length + 1).fill(0)
  for (const referenceWord of reference) {
    const currentRow = [0]
    for (const [column, savedWord] of saved.entries()) {
      const diagonal = previousRow[column] ?? 0
      const above = previousRow[column + 1] ?? 0
      const left = currentRow[column] ?? 0
      // A match extends the order that came before both words; otherwise the better neighbour stays.
      currentRow.push(referenceWord === savedWord ? diagonal + 1 : Math.max(above, left))
    }
    previousRow = currentRow
  }
  return previousRow[saved.length] ?? 0
}

function share(part: number, whole: number): number {
  return whole === 0 ? 1 : part / whole
}

/**
 * Compares the texts that `readLiveText` and `readSavedText` return, word by word. A text that is
 * empty on both sides scores 1 on every measure, and a saved text that has no word of the reference
 * scores 0 on order. `order` ignores the words that were lost, so it is read together with `kept`.
 */
export function compare(reference: readonly string[], saved: readonly string[]): Scores {
  const referenceWords = wordsOf(reference)
  const savedWords = wordsOf(saved)
  const shared = sharedWords(referenceWords, savedWords)
  const nothingWasToBeKept = referenceWords.length === 0
  const inOrder = wordsInSharedOrder(referenceWords, savedWords)
  const noneShared = nothingWasToBeKept ? 1 : 0
  const order = shared > 0 ? inOrder / shared : noneShared
  return {
    kept: share(shared, referenceWords.length),
    noExtra: share(shared, savedWords.length),
    order,
  }
}

/** What names a resource among those of a page: a font and an image of the same bytes differ. */
const resourceKey = ({ kind, hash }: { kind: string; hash: string }): string => `${kind}:${hash}`

export interface ResourceScores {
  /** The share of the weight of the reference's images and fonts that the saved page still shows. */
  resources: number
  /** The share of the reference's style declarations that the saved page still has. */
  styles: number
}

/**
 * Compares what two pages show of images, fonts and style. A resource is kept when the saved page
 * shows as many with the same bytes; the weight of the ones that are not is what is lost. A page
 * that shows none scores 1 on `resources`, and one that declares none scores 1 on `styles`. If
 * the resources of the reference weigh nothing together, they are counted in place of weighed.
 */
export function compareResources(reference: PageResources, saved: PageResources): ResourceScores {
  const remaining = countWords(saved.uses.map(resourceKey))
  // The heaviest copies are the ones kept, so that the order of the page does not decide the loss.
  const byWeight = [...reference.uses].sort((first, second) => second.weight - first.weight)
  let total = 0
  let lost = 0
  let lostCount = 0
  for (const use of byWeight) {
    total += use.weight
    const key = resourceKey(use)
    const left = remaining.get(key) ?? 0
    if (left > 0) remaining.set(key, left - 1)
    else {
      lost += use.weight
      lostCount += 1
    }
  }
  const kept = sharedWords(reference.declarations, saved.declarations)
  return {
    // Resources that weigh nothing between them are counted, so that losing all of them shows.
    resources: total > 0 ? 1 - lost / total : 1 - lostCount / Math.max(reference.uses.length, 1),
    styles: share(kept, reference.declarations.length),
  }
}

export interface BoxScores {
  /** The share of the area of the reference's innermost boxes that the saved page has where they stand. */
  boxes: number
  /** The share of all boxes, of the reference and of the saved page, that stand where one of the other is. */
  placed: number
}

const isNear = (first: number, second: number, limitPx: number): boolean =>
  Math.abs(first - second) <= limitPx

/** How far apart two boxes are, as the sum of the differences of their corner and their size. */
const distance = (first: PageBox, second: PageBox): number =>
  Math.abs(first.x - second.x) +
  Math.abs(first.y - second.y) +
  Math.abs(first.width - second.width) +
  Math.abs(first.height - second.height)

/** Whether the corner and the size of `saved` are each within `limitPx` of those of `reference`. */
const isSameBox = (reference: PageBox, saved: PageBox, limitPx: number): boolean =>
  isNear(reference.x, saved.x, limitPx) &&
  isNear(reference.y, saved.y, limitPx) &&
  isNear(reference.width, saved.width, limitPx) &&
  isNear(reference.height, saved.height, limitPx)

/**
 * Compares where two pages put their boxes. Each box of the reference is paired with the nearest
 * unpaired box of the saved page of the same kind, so that a box added early does not shift the rest,
 * and is kept when its corner and its size are each within `limitPx` pixels.
 *
 * `boxes` is the share of the area of the reference's innermost boxes that are kept, which is what
 * the eye sees; the boxes that hold others would count the same area again. `placed` counts every
 * box, so that a fixture fails for one box moved, lost or added. A page with no box scores 1.
 */
export function compareBoxes(
  reference: readonly PageBox[],
  saved: readonly PageBox[],
  limitPx: number,
): BoxScores {
  const unpaired = Map.groupBy(saved, ({ kind }) => kind)
  let leafArea = 0
  let keptArea = 0
  let placed = 0
  for (const box of reference) {
    const candidates = unpaired.get(box.kind) ?? []
    let nearest = -1
    for (const [at, other] of candidates.entries())
      if (nearest < 0 || distance(box, other) < distance(box, candidates[nearest] as PageBox))
        nearest = at
    const other = nearest < 0 ? undefined : candidates.splice(nearest, 1)[0]
    const isKept = other !== undefined && isSameBox(box, other, limitPx)
    if (isKept) placed += 1
    if (box.isLeaf) {
      leafArea += box.width * box.height
      if (isKept) keptArea += box.width * box.height
    }
  }
  const all = Math.max(reference.length, saved.length)
  return {
    boxes: leafArea === 0 ? 1 : keptArea / leafArea,
    placed: all === 0 ? 1 : placed / all,
  }
}

export interface PixelScores {
  /** The share of the reference's pixels that the saved page shows the same, or nearly. */
  pixels: number
}

/**
 * Compares two screenshots pixel by pixel. A pixel is the same when no channel differs by more than
 * `tolerance`, which leaves out the noise of anti-aliasing. Images of different sizes score 0,
 * as no pixel stands where the other's does.
 */
export function comparePixels(reference: Pixels, saved: Pixels, tolerance: number): PixelScores {
  if (reference.width !== saved.width || reference.height !== saved.height) return { pixels: 0 }
  const count = reference.width * reference.height
  let same = 0
  for (let pixel = 0; pixel < count; pixel += 1)
    if (isSamePixel(reference, saved, pixel, tolerance)) same += 1
  return { pixels: count === 0 ? 1 : same / count }
}

/** Whether the pixel with this index is the same colour in both images, which have one size. */
function isSamePixel(reference: Pixels, saved: Pixels, pixel: number, tolerance: number): boolean {
  return [0, 1, 2, 3].every((channel) => {
    const byte = pixel * 4 + channel
    return Math.abs((reference.rgba[byte] ?? 0) - (saved.rgba[byte] ?? 0)) <= tolerance
  })
}

export interface StateScores {
  /** The share of the reference's state, such as a checked box or an open dialog, that the saved page holds. */
  state: number
}

/** The kind of a state line: what stands before its first colon. */
const kindOfState = (line: string): string => line.slice(0, Math.max(line.indexOf(':'), 0))

/**
 * Compares the state of two pages, each as lines of `kind:content`. Within each kind, a line of the
 * reference is kept when the saved page has it in the same order, so that two controls that swap
 * what they hold lose a line, and one control that is lost loses one line and shifts none. A page
 * with no state scores 1, and state that only the saved page holds costs nothing.
 */
export function compareState(reference: readonly string[], saved: readonly string[]): StateScores {
  const savedByKind = Map.groupBy(saved, kindOfState)
  let kept = 0
  for (const [kind, lines] of Map.groupBy(reference, kindOfState))
    kept += wordsInSharedOrder(lines, savedByKind.get(kind) ?? [])
  return { state: share(kept, reference.length) }
}
