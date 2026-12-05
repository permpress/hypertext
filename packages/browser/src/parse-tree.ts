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
 * in a page. Only `import type` is allowed above. It reads every property through the getter on
 * the prototype, because the markup under test can shadow a property by name: a `form` that holds
 * a control named `attributes` answers `form.attributes` with that control and hides the form's
 * own attributes, and an element named for a property of the document does the same there. It
 * still trusts the page's own prototypes: a page that patched the DOM before this runs can make
 * it read a different tree, and a page that enforces Trusted Types makes `parseFromString` throw.
 * Both leave the in-page route unable to verify, and a throw is a refusal.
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

  /** The getter that `prototype` defines for `name`, as a function of the object it reads. */
  const getterOf = <Value>(prototype: object, name: string): ((target: object) => Value) => {
    const get = Object.getOwnPropertyDescriptor(prototype, name)?.get
    if (get === undefined) throw new Error(`${name} has no getter to read it with`)
    return (target) => get.call(target) as Value
  }
  const nodeTypeOf = getterOf<number>(Node.prototype, 'nodeType')
  const childNodesOf = getterOf<NodeListOf<ChildNode>>(Node.prototype, 'childNodes')
  const namespaceOf = getterOf<string | null>(Element.prototype, 'namespaceURI')
  const localNameOf = getterOf<string>(Element.prototype, 'localName')
  const attributesOf = getterOf<NamedNodeMap>(Element.prototype, 'attributes')
  const attributeNameOf = getterOf<string>(Attr.prototype, 'name')
  const attributeValueOf = getterOf<string>(Attr.prototype, 'value')
  const dataOf = getterOf<string>(CharacterData.prototype, 'data')
  const contentOf = getterOf<DocumentFragment>(HTMLTemplateElement.prototype, 'content')
  const doctypeOf = getterOf<DocumentType | null>(Document.prototype, 'doctype')
  const rootOf = getterOf<Element | null>(Document.prototype, 'documentElement')
  const compatModeOf = getterOf<string>(Document.prototype, 'compatMode')
  const doctypeNameOf = getterOf<string>(DocumentType.prototype, 'name')
  const publicIdOf = getterOf<string>(DocumentType.prototype, 'publicId')
  const systemIdOf = getterOf<string>(DocumentType.prototype, 'systemId')
  const getAttribute = (element: Element, name: string): string | null =>
    Element.prototype.getAttribute.call(element, name)

  const readNode = (node: Node, remaining: number): TreeNode => {
    const type = nodeTypeOf(node)
    if (type === ELEMENT_NODE) return readElement(node as Element, remaining)
    if (type === TEXT_NODE) return dataOf(node)
    // A parser makes processing instructions into comments, and never makes the other kinds.
    if (type === COMMENT_NODE || type === PROCESSING_INSTRUCTION_NODE) {
      return { comment: dataOf(node) }
    }
    throw new Error(`a node of type ${type} cannot be read`)
  }

  const readChildren = (parent: Node, remaining: number): TreeNode[] =>
    Array.from(childNodesOf(parent), (child) => readNode(child, remaining))

  const readElement = (element: Element, remaining: number): TreeElement => {
    const namespace = namespaces.get(namespaceOf(element))
    if (namespace === undefined)
      throw new Error(`the namespace ${namespaceOf(element)} is not read`)
    const name = localNameOf(element)
    const tree: TreeElement = {
      namespace,
      name,
      attributes: Array.from(attributesOf(element), (attribute): [string, string] => [
        attributeNameOf(attribute),
        attributeValueOf(attribute),
      ]),
      children: readChildren(element, remaining),
    }
    if (namespace !== 'html') return tree
    if (name === 'template') tree.content = readChildren(contentOf(element), remaining)
    const srcdoc = name === 'iframe' ? getAttribute(element, 'srcdoc') : null
    if (srcdoc !== null && remaining > 0) tree.srcdoc = readDocument(srcdoc, remaining - 1)
    return tree
  }

  const readDocument = (text: string, remaining: number): TreeDocument => {
    const parsed = new DOMParser().parseFromString(text, 'text/html')
    const doctype = doctypeOf(parsed)
    const documentElement = rootOf(parsed)
    if (documentElement === null) throw new Error('the document has no root element')
    // Identifiers can select limited-quirks mode, which `compatMode` does not show, so they
    // become part of the name and stop a match.
    const identifiers = doctype ? `${publicIdOf(doctype)}${systemIdOf(doctype)}` : ''
    return {
      doctypeName: doctype
        ? doctypeNameOf(doctype) + (identifiers === '' ? '' : ` ${identifiers}`)
        : null,
      compatMode: compatModeOf(parsed) === 'CSS1Compat' ? 'standards' : 'quirks',
      extra: Array.from(childNodesOf(parsed))
        .filter((node) => node !== documentElement && nodeTypeOf(node) !== DOCTYPE_NODE)
        .map((node) => readNode(node, remaining)),
      root: readElement(documentElement, remaining),
    }
  }

  return readDocument(html, depthLimit)
}
