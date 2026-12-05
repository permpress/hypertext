/**
 * One step of a verifier's `path`: a node by name and by index among all children of its parent
 * (`#text`, `#comment` and `#missing` stand for nodes that are not elements), a move into a
 * `template`'s content or a frame's `srcdoc`, or the document itself.
 */
export type PathStep = { name: string; index: number } | 'srcdoc' | 'content' | '#document'

/** An index of at most 15 digits stays below 2^53, so `Number` reads it exactly. */
const NODE_STEP = /^([^/[\]]+)\[(0|[1-9]\d{0,14})\]$/
/** Nesting across frames and templates stays under 2 * 512 levels, so a longer path is not one the verifier wrote. */
const MAX_PATH_STEPS = 4096

/**
 * Reads a `path` in the grammar of `matchTrees`: steps joined by `/`. Returns `null` for text
 * that is not such a path, because a verifier may be wrong or hostile and a repair must then not run.
 */
export function parsePath(path: unknown): PathStep[] | null {
  if (typeof path !== 'string' || path === '') return null
  const texts = path.split('/')
  if (texts.length > MAX_PATH_STEPS) return null
  const steps: PathStep[] = []
  for (const text of texts) {
    if (text === 'srcdoc' || text === 'content' || text === '#document') {
      steps.push(text)
      continue
    }
    const match = NODE_STEP.exec(text)
    if (!match) return null
    steps.push({ name: match[1] as string, index: Number(match[2]) })
  }
  return steps
}
