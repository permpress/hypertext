import type { TreeDocument, TreeElement, TreeNode, Verifier } from '../src/index.ts'

export function el(
  name: string,
  children: TreeNode[] = [],
  attributes: [string, string][] = [],
): TreeElement {
  return { namespace: 'html', name, attributes, children }
}

/** `<!doctype html><html><head></head><body>…</body></html>`: the body is `html[0]/body[1]`. */
export function page(...body: TreeNode[]): TreeDocument {
  return {
    doctypeName: 'html',
    compatMode: 'standards',
    extra: [],
    root: el('html', [el('head'), el('body', body)]),
  }
}

export const BODY = 'html[0]/body[1]'

export function bodyOf(doc: TreeDocument): TreeNode[] {
  return ((doc.root.children[1] as TreeElement).children ?? []) as TreeNode[]
}

/** The body as short text, such as `p(a) div(in) p(b)`, to compare a repaired tree at a glance. */
export function shape(nodes: readonly TreeNode[]): string {
  return nodes
    .map((node) => {
      if (typeof node === 'string') return JSON.stringify(node)
      if ('comment' in node) return '<!>'
      return `${node.name}(${shape(node.children)})`
    })
    .join(' ')
}

export function namesIn(nodes: readonly TreeNode[]): Set<string> {
  const names = new Set<string>()
  for (const node of nodes) {
    if (typeof node === 'string' || 'comment' in node) continue
    names.add(node.name)
    for (const name of namesIn(node.children)) names.add(name)
  }
  return names
}

function stepOf(node: TreeNode, index: number): string {
  if (typeof node === 'string') return `#text[${index}]`
  if ('comment' in node) return `#comment[${index}]`
  return `${node.name}[${index}]`
}

type Defect = (node: TreeElement, parent: TreeElement) => boolean

function firstDefect(element: TreeElement, path: string, isDefect: Defect): string | undefined {
  for (let index = 0; index < element.children.length; index += 1) {
    const child = element.children[index] as TreeNode
    if (typeof child === 'string' || 'comment' in child) continue
    const childPath = `${path}/${stepOf(child, index)}`
    if (isDefect(child, element)) return childPath
    const deeper = firstDefect(child, childPath, isDefect)
    if (deeper) return deeper
    const frame =
      child.srcdoc && firstDefect(child.srcdoc.root, `${childPath}/srcdoc/html[0]`, isDefect)
    if (frame) return frame
  }
  return undefined
}

const BLOCKS = new Set(['div', 'ul', 'h1'])

/** What a parser makes of a few nestings, as a rule on the intended tree: a `p` holding a block, an `a` in an `a`, a `tr` in a `table`. */
const STANDARD_DEFECTS: Defect = (node, parent) =>
  (parent.name === 'p' && BLOCKS.has(node.name)) ||
  (parent.name === 'a' && node.name === 'a') ||
  (parent.name === 'table' && node.name === 'tr')

/**
 * A verifier with no browser: the first node that breaks `isDefect` is a mismatch at its path,
 * and a tree with none matches. It reads the intended tree only, so it stands for a parser that
 * flattens exactly these nestings.
 */
export function ruleVerifier(isDefect: Defect = STANDARD_DEFECTS): Verifier & { calls: string[] } {
  const calls: string[] = []
  const verify: Verifier = async (bytes, intended) => {
    calls.push(new TextDecoder().decode(bytes))
    const path = firstDefect(intended.root, 'html[0]', isDefect)
    return path === undefined
      ? { ok: true }
      : { ok: false, reason: 'mismatch', path, detail: 'the parser read no node here' }
  }
  return Object.assign(verify, { calls })
}
