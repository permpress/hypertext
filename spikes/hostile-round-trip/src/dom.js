// Page-side: read a DOM through prototype getters (form controls can clobber plain property reads).
;(() => {
  const E2 = (globalThis.E2 ??= {})
  const get = (proto, p) => { const g = Object.getOwnPropertyDescriptor(proto, p).get; return (o) => g.call(o) }
  const D = (E2.D = {
    type: get(Node.prototype, 'nodeType'), kids: get(Node.prototype, 'childNodes'), data: get(CharacterData.prototype, 'data'),
    ns: get(Element.prototype, 'namespaceURI'), name: get(Element.prototype, 'localName'), attrs: get(Element.prototype, 'attributes'),
    shadow: get(Element.prototype, 'shadowRoot'), content: get(HTMLTemplateElement.prototype, 'content'),
    root: get(Document.prototype, 'documentElement'), base: get(Node.prototype, 'baseURI'),
  })
  E2.fromDom = (node) => {
    const t = D.type(node)
    if (t === 3 || t === 4) return { t: 'text', v: D.data(node) }
    if (t !== 1) return { t: 'comment' }
    const uri = D.ns(node), ns = E2.NS[uri] ?? uri, n = D.name(node)
    const a = [...D.attrs(node)].map((x) => [x.namespaceURI ? `{${E2.ATTR_NS[x.namespaceURI] ?? x.namespaceURI}}${x.localName}` : x.name, x.value])
    const out = { t: 'el', ns, n, a: a.sort((p, q) => (p[0] < q[0] ? -1 : 1)), c: E2.fromList(D.kids(node)) }
    if (ns === 'html' && n === 'template') out.tc = E2.fromList(D.kids(D.content(node)))
    const s = D.shadow(node)
    if (s) { out.s = E2.fromList(D.kids(s)); out.sm = s.mode }
    return out
  }
  E2.fromList = (list) => E2.mergeText([...list].map(E2.fromDom))
  E2.chromeParsers = {
    // DOMParser: scripting disabled, declarative shadow templates stay visible.
    domparser: (h) => [E2.applyShadow(E2.fromDom(D.root(new DOMParser().parseFromString(h, 'text/html'))))],
    // parseHTMLUnsafe: scripting disabled, attaches declarative shadow roots (closed ones become invisible).
    unsafe: (h) => [E2.fromDom(D.root(Document.parseHTMLUnsafe(h)))],
  }
})()
