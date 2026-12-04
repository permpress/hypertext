// Runs inside a page (Chrome, Firefox, WebKit). Defines window.E9: a canonical tree reader, a
// serializer like the one the packer would write, a builder for hand-made trees, and the repairs.
(() => {
  const H = 'http://www.w3.org/1999/xhtml'
  const SVG = 'http://www.w3.org/2000/svg'
  const MATH = 'http://www.w3.org/1998/Math/MathML'
  const XLINK = 'http://www.w3.org/1999/xlink'
  const SHORT = new Map([[H, 'h'], [SVG, 'svg'], [MATH, 'm']])
  const shortNs = (u) => (u === null ? '' : (SHORT.get(u) ?? u))

  // ---- canonical tree: what a parser read, as plain data. Non-enumerable `$` keeps the live node.
  function canon(holder) {
    const owners = new Map()
    let counter = 0
    const number = (list) => {
      for (const node of list)
        if (node.nodeType === 1) {
          owners.set(node, counter++)
          number(node.localName === 'template' && node.namespaceURI === H ? [...node.content.childNodes, ...node.childNodes] : node.childNodes)
        }
    }
    number(holder.childNodes)
    const list = (nodes) => {
      const out = []
      for (const node of nodes) {
        if (node.nodeType === 3 || node.nodeType === 4) {
          if (node.data === '') continue
          const last = out[out.length - 1]
          if (last && last.x !== undefined) {
            last.x += node.data
            last.$all.push(node)
          } else {
            const entry = { x: node.data }
            Object.defineProperty(entry, '$', { value: node })
            Object.defineProperty(entry, '$all', { value: [node] })
            out.push(entry)
          }
        } else if (node.nodeType === 8) {
          const entry = { c: node.data }
          Object.defineProperty(entry, '$', { value: node })
          out.push(entry)
        } else if (node.nodeType === 7) {
          const entry = { pi: node.target, d: node.data }
          Object.defineProperty(entry, '$', { value: node })
          out.push(entry)
        } else if (node.nodeType === 1) {
          const entry = { n: node.localName, s: shortNs(node.namespaceURI) }
          if (node.prefix) entry.p = node.prefix
          entry.a = [...node.attributes].map((a) => (a.namespaceURI ? [a.name, a.value, shortNs(a.namespaceURI)] : [a.name, a.value]))
          if (node.shadowRoot) entry.sh = true
          if (node.namespaceURI === H && 'form' in node && node.form) entry.o = owners.get(node.form)
          const isTemplate = node.localName === 'template' && node.namespaceURI === H
          entry.k = list(node.childNodes)
          if (isTemplate) entry.t = list(node.content.childNodes)
          Object.defineProperty(entry, '$', { value: node })
          out.push(entry)
        } else {
          out.push({ other: node.nodeType })
        }
      }
      return out
    }
    return list(holder.childNodes)
  }

  // shallow signature of one canonical node
  const sig = (e) => (e === undefined ? 'END' : JSON.stringify(e.x !== undefined ? ['x', e.x] : e.c !== undefined ? ['c', e.c] : e.pi !== undefined ? ['pi', e.pi, e.d] : [e.n, e.s, e.p, e.a, e.o, e.sh]))

  // first difference between two canonical lists: { parent, index, a, b, path } or null
  function firstDiff(a, b, parent = null, path = []) {
    const length = Math.max(a.length, b.length)
    for (let i = 0; i < length; i++) {
      const x = a[i], y = b[i]
      if (x === undefined || y === undefined || sig(x) !== sig(y)) return { parent, index: i, a: x, b: y, path: [...path, i], aList: a }
      if (x.k) {
        const inner = firstDiff(x.k, y.k, x, [...path, i, 'k'])
        if (inner) return inner
      }
      if (x.t) {
        const inner = firstDiff(x.t, y.t ?? [], x, [...path, i, 't'])
        if (inner) return inner
      }
    }
    return null
  }

  // ---- serializer, as the packer would write one (HTML fragment algorithm plus the leading-newline fix)
  const VOID = new Set(['area', 'base', 'basefont', 'bgsound', 'br', 'col', 'embed', 'frame', 'hr', 'img', 'input', 'keygen', 'link', 'meta', 'param', 'source', 'track', 'wbr'])
  const RAW = new Set(['style', 'script', 'xmp', 'iframe', 'noembed', 'noframes', 'plaintext', 'noscript'])
  const escText = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\r/g, '&#13;')
  const escAttr = (t) => t.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\r/g, '&#13;')
  function serialize(holder, options = {}) {
    const { newlineFix = true } = options
    const write = (parent) => {
      let out = ''
      const isHtml = parent.nodeType === 1 && parent.namespaceURI === H
      const parentName = parent.nodeType === 1 ? parent.localName : ''
      const nodes = parent.nodeType === 1 && parentName === 'template' && isHtml ? parent.content.childNodes : parent.childNodes
      let first = true
      for (const node of nodes) {
        if (node.nodeType === 3 || node.nodeType === 4) {
          let data = node.data
          const raw = isHtml && RAW.has(parentName)
          let text = raw ? data : escText(data)
          if (newlineFix && first && isHtml && (parentName === 'pre' || parentName === 'textarea' || parentName === 'listing') && data.startsWith('\n')) text = `\n${text}`
          out += text
        } else if (node.nodeType === 8) out += `<!--${node.data}-->`
        else if (node.nodeType === 7) out += `<?${node.target} ${node.data}>`
        else if (node.nodeType === 1) {
          const foreign = node.namespaceURI === H || node.namespaceURI === SVG || node.namespaceURI === MATH
          const name = foreign ? node.localName : node.tagName
          out += `<${name}`
          for (const a of node.attributes) out += ` ${a.name}="${escAttr(a.value)}"`
          out += '>'
          if (node.namespaceURI === H && VOID.has(node.localName)) { first = false; continue }
          out += write(node)
          out += `</${name}>`
        }
        first = false
      }
      return out
    }
    return write(holder)
  }

  const wrap = (body) => `<!doctype html><html><head><meta charset="utf-8"><title>t</title></head><body>${body}</body></html>`

  function frame(srcdoc, sandbox) {
    return new Promise((resolve) => {
      const f = document.createElement('iframe')
      if (sandbox) f.setAttribute('sandbox', 'allow-same-origin')
      f.onload = () => resolve(f)
      f.srcdoc = srcdoc
      document.body.appendChild(f)
    })
  }
  async function reparse(s) {
    const f = await frame(wrap(s))
    const tree = canon(f.contentDocument.body)
    f.remove()
    return tree
  }
  // The same bytes read with scripting off, as DOMParser does.
  function reparseNoScript(s) {
    return canon(new DOMParser().parseFromString(wrap(s), 'text/html').body)
  }

  // ---- builder for hand-made trees
  function build(doc, spec, parent) {
    if (typeof spec === 'string') return parent.appendChild(doc.createTextNode(spec))
    const [tag, second, ...rest] = spec
    const hasAttrs = second && typeof second === 'object' && !Array.isArray(second)
    const attrs = hasAttrs ? second : {}
    const kids = hasAttrs ? rest : second === undefined ? [] : [second, ...rest]
    if (tag === '#c') return parent.appendChild(doc.createComment(kids[0] ?? ''))
    if (tag === '#pi') return parent.appendChild(doc.createProcessingInstruction(kids[0], kids[1] ?? ''))
    let el
    const m = /^(svg|math|html|doc):(.*)$/.exec(tag)
    if (m) {
      const ns = { svg: SVG, math: MATH, html: H }[m[1]]
      el = ns ? doc.createElementNS(ns, m[2]) : doc.createElement(m[2])
    } else el = doc.createElement(tag)
    for (const [k, v] of Object.entries(attrs)) {
      if (k.startsWith('xlink:')) el.setAttributeNS(XLINK, k, v)
      else if (k.startsWith('ns!')) el.setAttributeNS(null, k.slice(3), v)
      else if (k.startsWith('plain!')) el.setAttribute(k.slice(6), v)
      else el.setAttribute(k, v)
    }
    parent.appendChild(el)
    for (const kid of kids) {
      if (Array.isArray(kid) && kid[0] === '#content') for (const inner of kid.slice(1)) build(doc, inner, el.content)
      else build(doc, kid, el)
    }
    return el
  }

  // ---- repairs. Each takes (parent, node, ctx) and changes the live tree; returns a loss or null.
  const WRAPPER_FOR = {
    li: ['ul'], dt: ['dl'], dd: ['dl'], tr: ['tbody'], td: ['tr'], th: ['tr'], tbody: ['table'], thead: ['table'], tfoot: ['table'],
    caption: ['table'], colgroup: ['table'], col: ['colgroup'], rt: ['ruby'], rp: ['ruby'], rb: ['ruby'], legend: ['fieldset'], figcaption: ['figure'],
  }
  const TABLE_PARENTS = new Set(['table', 'thead', 'tbody', 'tfoot', 'tr'])
  const copyAttrs = (from, to, { dropId = false } = {}) => {
    for (const a of from.attributes) {
      if (dropId && (a.name === 'id' || a.name === 'name')) continue
      try { a.namespaceURI ? to.setAttributeNS(a.namespaceURI, a.name, a.value) : to.setAttribute(a.name, a.value) } catch { /* a name only the parser could make */ }
    }
  }
  const make = (doc, name) => doc.createElementNS(H, name)
  // The holder is the document's body: nothing may be moved out of it or turned into another element.
  const isHolder = (node) => node.nodeType === 1 && node === node.ownerDocument.body
  function replaceTag(node, name) {
    const doc = node.ownerDocument
    const el = make(doc, name)
    copyAttrs(node, el)
    const src = node.localName === 'template' && node.namespaceURI === H ? node.content : node
    while (src.firstChild) el.appendChild(src.firstChild)
    node.replaceWith(el)
    return el
  }
  const REPAIRS = {
    drop: (P, N) => { N.remove(); return { code: 'dropped', tag: N.localName } },
    hoist: (P, N) => {
      if (isHolder(P) || !P.parentNode || P.nodeType !== 1) return undefined // top level: nothing to hoist out of
      P.after(N)
      return { code: 'moved', tag: N.localName }
    },
    split: (P, N) => {
      if (isHolder(P) || P.nodeType !== 1 || !P.parentNode) return undefined
      const tail = P.cloneNode(false)
      tail.removeAttribute('id')
      while (N.nextSibling) tail.appendChild(N.nextSibling)
      P.after(N)
      N.after(tail)
      if (!P.firstChild) P.remove()
      if (!tail.firstChild) tail.remove()
      return { code: 'split', tag: P.localName }
    },
    'retag-N-div': (P, N) => (N.nodeType === 1 && !(N.localName === 'div' && N.namespaceURI === H) ? (replaceTag(N, 'div'), { code: 'retagged', tag: N.localName, to: 'div' }) : undefined),
    'retag-N-span': (P, N) => (N.nodeType === 1 && !(N.localName === 'span' && N.namespaceURI === H) ? (replaceTag(N, 'span'), { code: 'retagged', tag: N.localName, to: 'span' }) : undefined),
    'retag-P-div': (P, N) => (P.nodeType === 1 && P.parentNode && !isHolder(P) && !(P.localName === 'div' && P.namespaceURI === H) ? (replaceTag(P, 'div'), { code: 'retagged', tag: P.localName, to: 'div' }) : undefined),
    'retag-P-span': (P, N) => (P.nodeType === 1 && P.parentNode && !isHolder(P) && !(P.localName === 'span' && P.namespaceURI === H) ? (replaceTag(P, 'span'), { code: 'retagged', tag: P.localName, to: 'span' }) : undefined),
    wrap: (P, N) => {
      if (N.nodeType !== 1) return undefined
      const doc = N.ownerDocument
      let chain
      if (P.nodeType === 1 && TABLE_PARENTS.has(P.localName)) {
        const need = { table: ['tbody', 'tr', 'td'], thead: ['tr', 'td'], tbody: ['tr', 'td'], tfoot: ['tr', 'td'], tr: ['td'] }[P.localName]
        const own = { table: ['tbody'], thead: ['tr'], tbody: ['tr'], tfoot: ['tr'], tr: ['td'] }[P.localName]
        chain = N.localName === 'tr' && P.localName === 'table' ? ['tbody'] : (P.localName === 'tr' || N.localName !== 'td') && N.localName !== 'th' ? need : own
        if (WRAPPER_FOR[N.localName] && N.localName === 'td') chain = ['tr']
        if (N.localName === 'td' || N.localName === 'th') chain = P.localName === 'table' ? ['tbody', 'tr'] : P.localName === 'tr' ? [] : ['tr']
        if (N.localName === 'tr' && P.localName !== 'table') chain = []
        if (chain.length === 0) return undefined
      } else if (WRAPPER_FOR[N.localName]) {
        chain = N.localName === 'td' || N.localName === 'th' ? ['table', 'tbody', 'tr'] : N.localName === 'tr' ? ['table', 'tbody'] : [...WRAPPER_FOR[N.localName]]
        if (['tbody', 'thead', 'tfoot', 'caption', 'colgroup'].includes(N.localName)) chain = ['table']
        if (N.localName === 'col') chain = ['table', 'colgroup']
      } else return undefined
      let inner = N
      for (const name of [...chain].reverse()) {
        const outer = make(doc, name)
        inner.replaceWith(outer)
        outer.appendChild(inner)
        inner = outer
      }
      return { code: 'wrapped', tag: N.localName, in: chain.join('>') }
    },
  }


  // A rule that knows tables: every child a table part cannot hold goes into the cell that holds it.
  const TABLE_OK = {
    table: new Set(['caption', 'colgroup', 'thead', 'tbody', 'tfoot', 'script', 'template', 'style']),
    thead: new Set(['tr', 'script', 'template', 'style']), tbody: new Set(['tr', 'script', 'template', 'style']), tfoot: new Set(['tr', 'script', 'template', 'style']),
    tr: new Set(['td', 'th', 'script', 'template', 'style']),
  }
  const TABLE_CHAIN = { table: ['tbody', 'tr', 'td'], thead: ['tr', 'td'], tbody: ['tr', 'td'], tfoot: ['tr', 'td'], tr: ['td'] }
  function tablePass(holder) {
    const doc = holder.ownerDocument
    const losses = []
    const visit = (parent) => {
      for (const node of [...parent.childNodes]) {
        if (node.nodeType === 1) visit(node)
      }
      if (parent.nodeType !== 1 || parent.namespaceURI !== H || !TABLE_OK[parent.localName]) return
      for (const node of [...parent.childNodes]) {
        if (node.nodeType === 8) continue
        if (node.nodeType === 3 && node.data.trim() === '') continue
        if (node.nodeType === 1 && node.namespaceURI === H && TABLE_OK[parent.localName].has(node.localName)) continue
        // a part that belongs lower down in the same table
        let chain = TABLE_CHAIN[parent.localName]
        if (node.nodeType === 1 && node.namespaceURI === H) {
          if (node.localName === 'tr' && parent.localName === 'table') chain = ['tbody']
          else if ((node.localName === 'td' || node.localName === 'th') && parent.localName !== 'tr') chain = parent.localName === 'table' ? ['tbody', 'tr'] : ['tr']
        }
        let inner = node
        const marker = doc.createComment('')
        parent.insertBefore(marker, node)
        for (const name of [...chain].reverse()) { const outer = make(doc, name); outer.appendChild(inner); inner = outer }
        marker.replaceWith(inner)
        losses.push({ code: 'wrapped', tag: node.localName ?? '#text', in: chain.join('>') })
      }
    }
    visit(holder)
    return losses
  }

  // The search loop: serialize, reparse, find the first difference, change the node there, again.
  async function repairLoop(holder, strategy, { max = 120, noScriptParse = false } = {}) {
    const losses = []
    if (strategy.startsWith('table+')) { losses.push(...tablePass(holder)); strategy = strategy.slice(6) }
    const seen = new Set()
    const attempts = new Map()
    let forceLast = false
    let tree = canon(holder)
    for (let step = 0; step <= max; step++) {
      const s = serialize(holder)
      const back = noScriptParse ? reparseNoScript(s) : await reparse(s)
      const diff = firstDiff(tree, back)
      if (!diff) return { status: 'converged', steps: step, losses, html: s, tree }
      const key = JSON.stringify(tree)
      if (seen.has(key) && strategy.includes('+') && !forceLast) { forceLast = true; seen.clear() }
      else if (seen.has(key)) return { status: 'cycle', steps: step, losses, html: s, tree, at: diff.path }
      seen.add(key)
      // The node that the parser did not keep where the intended tree has it, and its parent.
      let N = diff.a ? diff.a.$ ?? null : null
      let P = diff.parent ? diff.parent.$ : holder
      if (!diff.a) {
        // the parser has more than the tree: the tree's parent grew a node, so change the parent
        N = P.nodeType === 1 && P !== holder ? P : null
        P = N ? N.parentNode : null
      }
      if (diff.parent && diff.parent.t && diff.aList === diff.parent.t) P = diff.parent.$.content
      if (diff.a && diff.a.x !== undefined) {
        // a text node the parser moved: for text the node to repair is the text's parent
        N = diff.a.$
      }
      if (!N || !P) return { status: 'stuck', steps: step, losses, html: s, tree, at: diff.path, why: 'no node' }
      // A repair that leaves the same difference in the same place was the wrong one: escalate.
      const where = `${diff.path.join('.')}|${sig(diff.a)}`
      const tries = attempts.get(where) ?? 0
      attempts.set(where, tries + 1)
      const names = strategy.split('+')
      let loss
      for (const name of names.slice(step >= 8 || forceLast ? names.length - 1 : Math.min(tries, names.length - 1))) { loss = REPAIRS[name](P, N); if (loss) break }
      if (!loss) return { status: 'stuck', steps: step, losses, html: s, tree, at: diff.path, why: `${strategy} not applicable to ${N.nodeName} in ${P.nodeName}` }
      losses.push(loss)
      tree = canon(holder)
    }
    return { status: 'limit', steps: max, losses, html: serialize(holder), tree }
  }

  // Makes the live tree (iframe body) from a spec or a source, as a page holds it.
  async function make_live(item, sandbox = false) {
    const f = await frame(wrap(item.src ?? ''), sandbox)
    const doc = f.contentDocument
    if (item.spec) for (const s of item.spec) build(doc, s, doc.body)
    return { f, holder: doc.body }
  }
  const jsonTree = (t) => JSON.stringify(t)

  async function runCase(item, strategies, options = {}) {
    const { f, holder } = await make_live(item)
    const T = canon(holder)
    const S = serialize(holder, options)
    const T2 = await reparse(S)
    const T2s = reparseNoScript(S)
    const same = jsonTree(T) === jsonTree(T2)
    const diff = same ? null : firstDiff(T, T2)
    const out = {
      id: item.id, S, T: jsonTree(T), T2: jsonTree(T2), same, sameNoScript: jsonTree(T) === jsonTree(T2s),
      diffAt: diff ? diff.path.join('.') : null,
      diffA: diff && diff.a ? sig(diff.a).slice(0, 120) : null,
      diffB: diff && diff.b ? sig(diff.b).slice(0, 120) : null,
      repairs: {},
    }
    f.remove()
    if (!same) {
      for (const strategy of strategies) {
        const live = await make_live(item)
        const r = await repairLoop(live.holder, strategy)
        r.tree = undefined
        out.repairs[strategy] = r
        live.f.remove()
      }
    }
    return out
  }


  // ---- the page-writing rules of the serializer todo, reduced to what matters here (drops, no repair)
  const DROP_EL = new Set(['script', 'noscript', 'noembed', 'noframes', 'link', 'base', 'style', 'object', 'embed', 'applet', 'param', 'template', 'iframe', 'frame', 'frameset', 'image', 'svg', 'math', 'mglyph', 'malignmark', 'meta', 'title', 'head', 'html', 'body'])
  const DROP_URL_ATTR = new Set(['src', 'poster', 'data', 'background', 'action', 'formaction', 'ping', 'srcset', 'imagesrcset', 'cite', 'usemap', 'manifest', 'longdesc', 'codebase'])
  const schemeOf = (v) => { const c = v.replace(/[\t\n\r]/g, '').replace(/^[\u0000- ]+/, '').toLowerCase(); const m = /^([a-z][a-z0-9+.-]*):/.exec(c); return m ? m[1] : null }
  function filter(holder) {
    const losses = []
    const visit = (parent) => {
      for (const node of [...(parent.localName === 'template' && parent.namespaceURI === H ? parent.content.childNodes : parent.childNodes)]) {
        if (node.nodeType === 8 || node.nodeType === 7) { node.remove(); continue }
        if (node.nodeType !== 1) continue
        const html = node.namespaceURI === H
        if (!html || DROP_EL.has(node.localName) || !/^[a-z][a-z0-9-]*$/.test(node.localName)) { losses.push({ code: 'element-dropped', tag: node.localName }); node.remove(); continue }
        for (const a of [...node.attributes]) {
          const n = a.name
          const bad = !/^[a-z][a-z0-9_.-]*$/.test(n) || n.startsWith('on') || n.startsWith('shadowroot') || n === 'attributionsrc' || n === 'style' || DROP_URL_ATTR.has(n)
            || (n === 'href' && !(['a', 'area'].includes(node.localName) && (a.value.startsWith('#') || ['http', 'https', 'mailto', 'tel'].includes(schemeOf(a.value)))))
          if (bad) { losses.push({ code: 'attribute-dropped', attr: n }); node.removeAttributeNode(a) }
        }
        if (node.localName === 'xmp' || node.localName === 'plaintext') { replaceTag(node, 'pre'); visit(parent); return }
        visit(node)
      }
    }
    visit(holder)
    return losses
  }
  // What a checker would call active or remote in a tree read back from bytes.
  function scan(tree, found = []) {
    for (const e of tree) {
      if (e.n === undefined) continue
      if (e.s !== 'h' || DROP_EL.has(e.n)) found.push(`element ${e.s}:${e.n}`)
      for (const [n, v] of e.a) if (n.startsWith('on') || (n === 'href' && !(v.startsWith('#') || ['http', 'https', 'mailto', 'tel'].includes(schemeOf(v)))) || DROP_URL_ATTR.has(n) || n === 'style') found.push(`attr ${e.n}[${n}]`)
      scan(e.k, found)
      if (e.t) scan(e.t, found)
    }
    return found
  }
  // Pokes every element, as a person or a hostile page's own handlers would, in the loaded file.
  function poke() {
    for (const el of document.getElementsByTagName('*')) {
      const href = el.getAttribute('href') || ''
      const types = ['mouseover', 'mouseenter', 'pointerover', 'focus', 'error', 'load', 'toggle']
      if (el.localName !== 'a' || href.startsWith('#') || href === '') types.push('click')
      for (const type of types) el.dispatchEvent(new MouseEvent(type, { bubbles: false, cancelable: true }))
    }
  }
  // Repair one step only, without the second look. Used as the control that shows why the loop must check.
  async function singlePass(holder, strategy) {
    const tree = canon(holder)
    const s = serialize(holder)
    const back = await reparse(s)
    const diff = firstDiff(tree, back)
    if (!diff || !diff.a) return { html: s, changed: false }
    const P = diff.parent ? diff.parent.$ : holder
    REPAIRS[strategy](P, diff.a.$)
    return { html: serialize(holder), changed: true }
  }
  async function holeRun(item, strategy, order) {
    const { f, holder } = await make_live(item, true)
    const losses = []
    let status = 'n/a'
    let steps = 0
    if (order === 'filter-repair') {
      losses.push(...filter(holder))
      const r = await repairLoop(holder, strategy)
      status = r.status; steps = r.steps; losses.push(...r.losses)
    } else if (order === 'repair-filter') {
      const r = await repairLoop(holder, strategy)
      status = r.status; steps = r.steps; losses.push(...r.losses)
      losses.push(...filter(holder))
    } else if (order === 'nofilter') {
      const r = await repairLoop(holder, strategy)
      status = r.status; steps = r.steps
    } else if (order === 'single-pass') {
      const r = await singlePass(holder, strategy)
      status = r.changed ? 'one-step' : 'unchanged'
    }
    const intended = canon(holder)
    const html = serialize(holder)
    const back = await reparse(html)
    const same = JSON.stringify(intended) === JSON.stringify(back)
    const out = { id: item.id, strategy, order, status, steps, losses: losses.length, lossKinds: [...new Set(losses.map((l) => l.code))], html, same, intendedHostile: scan(intended), reloadedHostile: scan(back) }
    f.remove()
    return out
  }

  // What a repair changes beyond looks: which link or form each text and control sits in, ids, node counts.
  function semanticsOf(holder) {
    const closest = (node, test) => { for (let n = node.parentNode; n && n !== holder.parentNode; n = n.parentNode) if (n.nodeType === 1 && test(n)) return n; return null }
    const texts = new Map(), controls = new Map()
    const walk = (parent) => {
      for (const n of parent.childNodes) {
        if (n.nodeType === 3 && n.data.trim() !== '') {
          const a = closest(n, (e) => e.localName === 'a' && e.hasAttribute('href'))
          const f = closest(n, (e) => e.localName === 'form')
          texts.set(n, { a: a ? a.getAttribute('href') : null, f: f ? 'form' : null })
        } else if (n.nodeType === 1) {
          if (n.namespaceURI === H && 'form' in n && ['input', 'button', 'select', 'textarea'].includes(n.localName)) controls.set(n, n.form ? `form#${n.form.getAttribute('id') ?? ''}` : null)
          walk(n.localName === 'template' && n.namespaceURI === H ? n.content : n)
        }
      }
    }
    walk(holder)
    const ids = [...holder.querySelectorAll('[id]')].map((e) => e.id)
    return { texts, controls, ids, text: holder.textContent, elements: holder.getElementsByTagName('*').length }
  }
  async function semantics(item, strategy) {
    const { f, holder } = await make_live(item)
    const before = semanticsOf(holder)
    const r = await repairLoop(holder, strategy)
    const after = semanticsOf(holder)
    let linkChanged = 0, formChanged = 0, textLost = 0
    for (const [node, was] of before.texts) {
      const now = after.texts.get(node)
      if (!now) { textLost++; continue }
      if (now.a !== was.a) linkChanged++
      if (now.f !== was.f) formChanged++
    }
    let ownerChanged = 0
    for (const [node, was] of before.controls) {
      if (!after.controls.has(node)) continue
      if (after.controls.get(node) !== was) ownerChanged++
    }
    const dupIds = after.ids.length - new Set(after.ids).size
    const out = { status: r.status, textLost, linkChanged, formChanged, ownerChanged, dupIds, textSame: before.text === after.text, elementsBefore: before.elements, elementsAfter: after.elements, textNodesBefore: before.texts.size }
    f.remove()
    return out
  }

  // "Adopt": take the tree the parser read as the new intended tree, write that, and look again,
  // until the tree reads back as itself. `withFilter` runs the page-writing rules on each tree read.
  async function adopt(item, withFilter, max = 12) {
    let cur = await make_live(item, !!withFilter)
    const lossKinds = []
    for (let step = 0; step <= max; step++) {
      if (withFilter) filter(cur.holder)
      const before = canon(cur.holder)
      const s = serialize(cur.holder)
      const next = await frame(wrap(s))
      const after = canon(next.contentDocument.body)
      const diff = firstDiff(before, after)
      if (!diff) { cur.f.remove(); next.remove(); return { status: 'converged', steps: step, html: s, scan: scan(after) } }
      lossKinds.push(diff.path.length)
      cur.f.remove()
      cur = { f: next, holder: next.contentDocument.body }
    }
    cur.f.remove()
    return { status: 'limit', steps: max }
  }

  window.E9 = { adopt, semantics, filter, scan, poke, singlePass, holeRun, canon, serialize, wrap, reparse, reparseNoScript, build, firstDiff, sig, repairLoop, runCase, make_live, REPAIRS, frame }
})()
