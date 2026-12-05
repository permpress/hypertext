// Makes a failing generated page small enough to read: drops one piece at a time while the page
// still fails. Greedy, so the result is small but not the smallest.
import type { Piece } from './hostile-build.ts'

const without = <T>(list: readonly T[], index: number): T[] => list.filter((_, at) => at !== index)

/** Every page that is `piece` with one thing taken out, somewhere inside it. */
function* smaller(piece: Piece): Generator<Piece> {
  for (let at = 0; at < piece.children.length; at += 1) {
    yield { ...piece, children: without(piece.children, at) }
  }
  for (let at = 0; at < piece.attributes.length; at += 1) {
    yield { ...piece, attributes: without(piece.attributes, at) }
  }
  const { shadow, ...withoutShadow } = piece
  if (shadow) {
    yield withoutShadow
    for (let at = 0; at < shadow.children.length; at += 1) {
      yield { ...piece, shadow: { ...shadow, children: without(shadow.children, at) } }
    }
  }
  const { frame, ...withoutFrame } = piece
  if (frame) {
    yield withoutFrame
    for (const inner of smaller(frame)) yield { ...piece, frame: inner }
  }
  for (const [at, child] of piece.children.entries()) {
    if (typeof child === 'string') continue
    for (const inner of smaller(child)) {
      yield {
        ...piece,
        children: piece.children.map((kept, index) => (index === at ? inner : kept)),
      }
    }
  }
  if (shadow) {
    for (const [at, child] of shadow.children.entries()) {
      if (typeof child === 'string') continue
      for (const inner of smaller(child)) {
        const children = shadow.children.map((kept, index) => (index === at ? inner : kept))
        yield { ...piece, shadow: { ...shadow, children } }
      }
    }
  }
}

/** Tries at most this many smaller pages by default, because each try runs the packer in a browser. */
const DEFAULT_TRIES = 300

/** `page` with pieces dropped while `fails` still holds for the rest. */
export async function shrink(
  page: Piece,
  fails: (candidate: Piece) => Promise<boolean>,
  maxTries = DEFAULT_TRIES,
): Promise<Piece> {
  let current = page
  let tries = 0
  let progressed = true
  while (progressed && tries < maxTries) {
    progressed = false
    for (const candidate of smaller(current)) {
      tries += 1
      if (tries > maxTries) break
      if (await fails(candidate)) {
        current = candidate
        progressed = true
        break
      }
    }
  }
  return current
}
