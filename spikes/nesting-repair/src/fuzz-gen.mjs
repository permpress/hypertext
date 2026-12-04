// Seeded random trees from a vocabulary of elements that a page can hold, with ordinary and odd nesting.
export function rng(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const HTML = ['div', 'p', 'span', 'a', 'b', 'i', 'em', 'table', 'tbody', 'thead', 'tr', 'td', 'th', 'caption', 'ul', 'ol', 'li', 'dl', 'dt', 'dd', 'form', 'button', 'select', 'option', 'optgroup', 'label', 'h1', 'h2', 'h3', 'pre', 'textarea', 'nobr', 'ruby', 'rt', 'rp', 'section', 'blockquote', 'fieldset', 'legend', 'details', 'summary', 'figure', 'figcaption', 'center', 'code', 'small', 'sub', 'h4']
const FOREIGN = ['svg:svg', 'svg:g', 'svg:foreignObject', 'svg:desc', 'svg:title', 'svg:a', 'math:math', 'math:mi', 'math:mtext', 'math:mrow', 'math:annotation-xml']
const LEAF = ['br', 'hr', 'img', 'input', 'wbr']
const TEXTS = ['x', 'hello world', ' ', '\nx', 'a<b&c']
export function randomTree(seed, { depth = 5, width = 4, foreign = 0.08 } = {}) {
  const r = rng(seed)
  const pick = (list) => list[Math.floor(r() * list.length)]
  const node = (d) => {
    const roll = r()
    if (d >= depth || roll < 0.2) return r() < 0.8 ? pick(TEXTS) : [pick(LEAF)]
    const tag = r() < foreign ? pick(FOREIGN) : r() < 0.04 ? 'template' : pick(HTML)
    const kids = []
    const n = Math.floor(r() * (width + 1))
    for (let i = 0; i < n; i++) kids.push(node(d + 1))
    if (tag === 'template') return ['template', ['#content', ...kids]]
    const attrs = tag === 'a' ? { href: '#x' } : tag === 'input' ? { name: 'n' } : null
    return attrs ? [tag, attrs, ...kids] : [tag, ...kids]
  }
  const top = []
  const n = 1 + Math.floor(r() * 3)
  for (let i = 0; i < n; i++) top.push(node(0))
  return top
}
