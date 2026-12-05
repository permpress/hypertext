import type { TreeDocument, TreeElement, TreeNode } from '@packmein/core'

/**
 * Reads `html` with the browser's own parser into the tree type of core. It runs a `DOMParser`,
 * whose document runs no script and loads nothing, and which leaves a declarative shadow root as
 * a `template` that this function can see, so that core can judge it.
 *
 * `depthLimit` is how many levels of `srcdoc` below the top document are parsed. An `iframe`
 * at the limit keeps its `srcdoc` attribute and gets no `srcdoc` document, which core reports as
 * too deep.
 *
 * It uses no import and no name outside itself, so `parseTree.toString()` runs as one expression
 * in a page. Only `import type` is allowed above. It trusts the page's own DOM: a page that
 * patched the DOM before this runs can make it read a different tree, and a page that enforces
 * Trusted Types makes `parseFromString` throw. Both leave the in-page route unable to verify, and
 * a throw is a refusal.
 */
export function parseTree(html: string, depthLimit = 8): TreeDocument {
  const namespaces = new Map<string | null, TreeElement['namespace']>([
    ['http://www.w3.org/1999/xhtml', 'html'],
    ['http://www.w3.org/2000/svg', 'svg'],
    ['http://www.w3.org/1998/Math/MathML', 'math'],
  ])
  // The `Node` constants, by value; this function may name nothing outside itself.
  const ELEMENT_NODE = 1
  const TEXT_NODE = 3
  const PROCESSING_INSTRUCTION_NODE = 7
  const COMMENT_NODE = 8
  const DOCTYPE_NODE = 10

  const readNode = (node: Node, remaining: number): TreeNode => {
    if (node.nodeType === ELEMENT_NODE) return readElement(node as Element, remaining)
    if (node.nodeType === TEXT_NODE) return (node as Text).data
    // A parser makes processing instructions into comments, and never makes the other kinds.
    if (node.nodeType === COMMENT_NODE || node.nodeType === PROCESSING_INSTRUCTION_NODE) {
      return { comment: (node as CharacterData).data }
    }
    throw new Error(`a node of type ${node.nodeType} cannot be read`)
  }

  const readChildren = (parent: Node, remaining: number): TreeNode[] =>
    Array.from(parent.childNodes, (child) => readNode(child, remaining))

  const readElement = (element: Element, remaining: number): TreeElement => {
    const namespace = namespaces.get(element.namespaceURI)
    if (namespace === undefined)
      throw new Error(`the namespace ${element.namespaceURI} is not read`)
    const tree: TreeElement = {
      namespace,
      name: element.localName,
      attributes: Array.from(element.attributes, (attribute): [string, string] => [
        attribute.name,
        attribute.value,
      ]),
      children: readChildren(element, remaining),
    }
    if (namespace !== 'html') return tree
    if (element.localName === 'template') {
      tree.content = readChildren((element as HTMLTemplateElement).content, remaining)
    }
    const srcdoc = element.localName === 'iframe' ? element.getAttribute('srcdoc') : null
    if (srcdoc !== null && remaining > 0) tree.srcdoc = readDocument(srcdoc, remaining - 1)
    return tree
  }

  const readDocument = (text: string, remaining: number): TreeDocument => {
    const parsed = new DOMParser().parseFromString(text, 'text/html')
    const { doctype, documentElement } = parsed
    if (documentElement === null) throw new Error('the document has no root element')
    // Identifiers can select limited-quirks mode, which `compatMode` does not show, so they
    // become part of the name and stop a match.
    const identifiers = doctype ? `${doctype.publicId}${doctype.systemId}` : ''
    return {
      doctypeName: doctype ? doctype.name + (identifiers === '' ? '' : ` ${identifiers}`) : null,
      compatMode: parsed.compatMode === 'CSS1Compat' ? 'standards' : 'quirks',
      extra: Array.from(parsed.childNodes)
        .filter((node) => node !== documentElement && node.nodeType !== DOCTYPE_NODE)
        .map((node) => readNode(node, remaining)),
      root: readElement(documentElement, remaining),
    }
  }

  return readDocument(html, depthLimit)
}
