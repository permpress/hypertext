// v1: a literal reading of the research report's serialiser rules, before any tightening.
;(() => {
  const E2 = (globalThis.E2 ??= {})
  const VOID = new Set('area base br col embed hr img input link meta source track wbr'.split(' '))
  const DROP = new Set('script noscript object embed base'.split(' '))
  const RAW = new Set('style script xmp iframe noembed noframes plaintext noscript'.split(' '))
  const text = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/ /g, '&nbsp;')
  const attr = (s) => text(s).replace(/"/g, '&quot;')
  E2.serializeV1 = (doc, opts = {}) => {
    const losses = []
    const walk = (node) => {
      if (node.nodeType === 3) return { html: null, m: { t: 'text', v: node.data } }
      if (node.nodeType !== 1) return null
      let n = node.localName
      const ns = E2.NS[node.namespaceURI] ?? node.namespaceURI
      if (DROP.has(n) || /[\s"'<>/=]/.test(n)) return null
      if (n === 'meta' && node.hasAttribute('http-equiv')) return null
      if (n === 'link' && /preload|preconnect|prefetch|modulepreload/i.test(node.getAttribute('rel') ?? '')) return null
      if (n === 'plaintext') n = 'pre'
      const attrs = []
      for (const a of node.attributes) {
        let name = a.name, v = a.value
        if (/[\s"'<>/=]/.test(name) || name.startsWith('on') || ['integrity', 'nonce', 'ping', 'srcdoc', 'srcset'].includes(name)) continue
        if (/^\s*javascript:/i.test(v)) continue
        if (['src', 'poster', 'background'].includes(name) && !v.startsWith('data:')) continue
        if (name === 'href' && n === 'a') { try { v = new URL(v, doc.baseURI).href } catch { continue } }
        if (name === 'style') v = v.replace(/url\(\s*["']?https?:[^)]*\)/gi, 'url("data:,")')
        attrs.push([name, v, a.namespaceURI ? `{${E2.ATTR_NS[a.namespaceURI]}}${a.localName}` : name])
      }
      if (n === 'iframe' && node.contentDocument) {
        attrs.push(['srcdoc', E2.serializeV1(node.contentDocument, opts).html, 'srcdoc'])
        if (!node.hasAttribute('sandbox')) attrs.push(['sandbox', '', 'sandbox'])
      }
      let html = '<' + n + attrs.map(([k, v]) => ` ${k}="${attr(v)}"`).join('') + '>'
      const m = { t: 'el', ns, n, a: attrs.map(([, v, k]) => [k, v]).sort((p, q) => (p[0] < q[0] ? -1 : 1)), c: [] }
      if (ns === 'html' && VOID.has(n)) return { html, m }
      const emit = (list, into) => {
        let s = ''
        for (const k of list) {
          const r = walk(k); if (!r) continue
          if (r.m.t === 'text') {
            let v = r.m.v
            if (n === 'style') { v = v.replace(/<\/style/gi, '<\\/style').replace(/url\(\s*["']?https?:[^)]*\)/gi, 'url("data:,")'); s += v }
            else if (ns === 'html' && RAW.has(n)) s += v
            else s += text(v)
            into.push({ t: 'text', v })
          } else { s += r.html; into.push(r.m) }
        }
        return s
      }
      if (node.shadowRoot) { m.s = []; m.sm = 'open'; html += `<template shadowrootmode="open">${emit(node.shadowRoot.childNodes, m.s)}</template>`; m.s = E2.mergeText(m.s) }
      if (ns === 'html' && n === 'template') { m.tc = []; html += emit(node.content.childNodes, m.tc); m.tc = E2.mergeText(m.tc) }
      else if (n !== 'iframe') {
        const inner = emit(node.childNodes, m.c); m.c = E2.mergeText(m.c)
        if ((n === 'pre' || n === 'textarea') && m.c[0]?.v?.startsWith('\n')) html += '\n'
        html += inner
      }
      return { html: html + `</${n}>`, m }
    }
    const r = walk(doc.documentElement)
    return { html: '<!DOCTYPE html>' + r.html, model: [r.m], losses }
  }
})()
