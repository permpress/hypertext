// Seeded generators: hostile page models, and byte-level mutations of skeletons.
import { PNG, res } from './fixtures.mjs'

export function rng(seed) {
  let a = seed >>> 0
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const int = (n) => Math.floor(next() * n)
  const pick = (list) => list[int(list.length)]
  const chance = (p) => next() < p
  return { next, int, pick, chance }
}

const A300 = 'A'.repeat(300)
export const HOSTILE_STRINGS = [
  '"', "'", '<', '>', '&', '&amp;', '&quot;', '&#13;', '</iframe>', '</template>', '</script>', '</style>', '</textarea>', '-->', '<!--', '*/', '/*', ']]>',
  '"><img src=x onerror=1>', "' onmouseover='x()", '<img src=x onerror=1>', '<iframe srcdoc="&lt;b&gt;">', 'javascript:1', 'JaVaScRiPt:1', 'java\tscript:1',
  'data:text/html,<script>1</script>', 'data:image/svg+xml;base64,PHN2Zz4=', `;base64,${A300}/onclick=x()`, `<a=;base64,${A300}/onmouseover=x()>`,
  'pmtoken', 'pmtoken00000000', 'pmtokenx', 'pmtok', 'en00000000', 'token', '\u0000', '\r\n', '\ud800', '﻿', '\u001b$B', '\u001b(B', '\n\nx', 'x',
  '<select><div><img src=x onerror=1></div></select>', '<textarea><a x="</textarea><select><img src=x onerror=1></select>">', '<svg onload=x()>', '<math><mtext><mglyph>',
  'http://remote.invalid/x', '#frag', 'about:srcdoc#x', 'mailto:a@b.c', ' ', '', 'é', ' ', 'a'.repeat(70),
]
const TAGS = [
  'p', 'div', 'span', 'a', 'b', 'i', 'em', 'ul', 'li', 'table', 'tbody', 'tr', 'td', 'h1', 'pre', 'textarea', 'title', 'select', 'option', 'button', 'form', 'label', 'details', 'summary',
  'iframe', 'img', 'video', 'audio', 'source', 'picture', 'canvas', 'noscript', 'script', 'style', 'plaintext', 'xmp', 'svg', 'math', 'template', 'object', 'embed', 'link', 'meta', 'base',
  'custom-el', 'SCRIPT', 'DIV', 'a b', 'frameset', 'input', 'br', 'hr', 'dialog', 'slot', 'listing', 'rt', 'ruby', 'mglyph', 'image',
]
const ATTRS = ['id', 'class', 'title', 'href', 'src', 'srcset', 'style', 'onclick', 'ONERROR', 'onload', 'alt', 'lang', 'dir', 'name', 'type', 'value', 'sandbox', 'srcdoc', 'xlink:href', 'a"b', 'shadowrootmode', 'width', 'poster', 'data-x', 'rel', 'content', 'http-equiv', 'charset', 'formaction', 'action', 'is', 'slot', 'hidden', 'contenteditable']
const SLOT_ATTRS = { img: 'src', video: 'src', audio: 'src', source: 'src', iframe: 'src', a: 'href' }

const MEDIA_TYPES = ['image/png', 'image/png', 'image/jpeg', 'image/gif', 'image/webp', 'video/mp4', 'audio/ogg', 'video/webm', 'image/svg+xml', 'text/html', 'IMAGE/PNG', 'image/png;x=1', '']
const BYTES = [
  () => PNG,
  () => Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0xfb, 0xff, 0xbf, 0x3e, 0x3f]),
  () => Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="fetch(\'http://remote.invalid/\')"><script>fetch("http://remote.invalid/")</script></svg>'),
  () => Buffer.from('<html><body onload="fetch(\'http://remote.invalid/\')"><script>fetch("http://remote.invalid/")</script></body></html>'),
  () => Buffer.alloc(0),
  () => Buffer.from(Array.from({ length: 300 }, (_, i) => (i * 37) & 255)),
]

const MILD_TAGS = ['div', 'span', 'section', 'b', 'i', 'em', 'article', 'a', 'img', 'img', 'video', 'audio', 'iframe', 'h1', 'ul']
const MILD_ATTRS = ['id', 'class', 'title', 'href', 'alt', 'lang', 'dir', 'name', 'width']

export function genModel(r, { frames = true, depth = 0, mild = false } = {}) {
  const handles = ['r1', 'r2', 'r3']
  const resources = new Map(handles.map((h) => [h, res(r.chance(0.8) ? r.pick(['image/png', 'image/jpeg', 'video/mp4', 'audio/ogg']) : r.pick(MEDIA_TYPES), r.pick(BYTES)(), r.chance(0.92) ? 'loaded' : 'failed')]))
  const str = () => (r.chance(0.4) ? r.pick(HOSTILE_STRINGS) : r.chance(0.3) ? r.pick(HOSTILE_STRINGS) + r.pick(HOSTILE_STRINGS) : `w${r.int(1000)}`)
  const node = (d) => {
    if (r.chance(0.3) || d > 4) return str()
    const tag = mild ? r.pick(MILD_TAGS) : r.chance(0.7) ? r.pick(TAGS.slice(0, 36)) : r.pick(TAGS)
    const attrs = []
    for (let i = r.int(4); i > 0; i--) attrs.push([r.pick(mild ? MILD_ATTRS : ATTRS), str()])
    const slot = SLOT_ATTRS[tag]
    if (slot && r.chance(0.7)) attrs.push([slot, { resource: r.pick(handles) }])
    if (r.chance(0.05)) attrs.push([r.pick(['src', 'poster', 'data']), { resource: r.pick(handles) }])
    const kids = []
    if (!(mild && (tag === 'img' || tag === 'video' || tag === 'audio' || tag === 'iframe'))) for (let i = r.int(4); i > 0; i--) kids.push(node(d + 1))
    if (mild && tag === 'video' && r.chance(0.5)) kids.push({ tag: 'source', attrs: [['src', { resource: r.pick(handles) }]], kids: [] })
    const out = { tag, attrs, kids }
    if (r.chance(0.12)) out.shadow = { kids: [node(d + 1), node(d + 1)] }
    if (tag === 'iframe' && frames && depth < 3 && r.chance(0.7)) out.frame = genModel(r, { frames, depth: depth + 1, mild }).doc
    if (tag === 'iframe' && !mild && r.chance(0.2)) out.kids.push(str())
    return out
  }
  const doc = {
    lang: r.chance(0.8) ? 'en' : r.pick(HOSTILE_STRINGS),
    dir: r.chance(0.2) ? r.pick(['ltr', 'rtl', 'x']) : undefined,
    head: Array.from({ length: r.int(3) }, () => node(2)),
    body: Array.from({ length: 1 + r.int(5) }, () => node(0)),
    bodyAttrs: r.chance(0.2) ? [[r.pick(ATTRS), str()]] : [],
  }
  return { doc, resources }
}

const SNIPPETS = [
  '" onclick="x()', "' onclick='x()", '"><img src=x onerror=1>', '<img src=x onerror=1>', '<iframe srcdoc="<img src=x onerror=1>">', '<iframe srcdoc="&lt;img src=x onerror=1&gt;">', '-->', '<!--', '--!>', '</iframe>', '</template>', '<select>', '<svg>', '<math>', '<style>',
  '</style>', '<script>', '<textarea>', '</textarea>', '<plaintext>', '<xmp>', '<noscript>', '<template shadowrootmode="closed">', '<template shadowrootmode=open>', '&quot;', '&amp;quot;', '&#34;', '&#x22;', ';base64,', 'data:text/html,', 'data:text/html;base64,', '%22', '\u001b$B', '\u0000',
  '<a=;base64,A/onclick=x()>', '/onclick=x()', ' onerror=x() ', '<meta charset="iso-2022-jp">', '<meta http-equiv="refresh" content="0;url=http://remote.invalid/">', '<base href="http://remote.invalid/">', '<link rel=stylesheet href=http://remote.invalid/x.css>',
  '<object data="data:text/html,<script>1</script>">', '<embed src="data:text/html,1">', '<iframe src="data:text/html,<script>fetch(`http://remote.invalid/`)</script>">', '<img src="http://remote.invalid/x.png">', '<video poster="http://remote.invalid/p.png">',
  '<form action="http://remote.invalid/"><button>', '<a href="http://remote.invalid/">', '<input type=image src="http://remote.invalid/">', '<svg><image href="http://remote.invalid/"/></svg>', '<math><annotation-xml encoding="text/html"><img src=x onerror=1>',
  '﻿', '\r', '=', '/', '"', "'", '<', '>', '&', ' ', '\n',
]
const REPLACEMENT_CHARS = [...'"\'<>&=/;` \n\t-!?xA0:%+']

/** One to three byte-level edits; half of the positions are near a token or a srcdoc attribute. */
export function mutate(r, skeleton, uses, prefix) {
  let s = skeleton
  const edits = 1 + r.int(3)
  const near = () => {
    const marks = []
    for (const u of uses) marks.push(s.indexOf(u.token))
    let at = s.indexOf('srcdoc="')
    if (at >= 0 && r.chance(0.3)) marks.push(at + 8)
    const live = marks.filter((m) => m >= 0)
    if (live.length && r.chance(0.55)) return Math.max(0, Math.min(s.length, r.pick(live) + r.int(40) - 12))
    return r.int(s.length + 1)
  }
  for (let e = 0; e < edits; e++) {
    const kind = r.int(11)
    const at = near()
    if (kind === 0) s = s.slice(0, at) + r.pick(REPLACEMENT_CHARS) + s.slice(at + 1)
    else if (kind <= 3) s = s.slice(0, at) + r.pick(SNIPPETS) + s.slice(at)
    else if (kind === 4) s = s.slice(0, at) + s.slice(at + 1 + r.int(20))
    else if (kind === 5 && uses.length) {
      const token = r.pick(uses).token
      s = s.slice(0, at) + token + s.slice(at)
    } else if (kind === 6 && uses.length) {
      const token = r.pick(uses).token
      const from = s.indexOf(token)
      if (from >= 0) {
        s = s.slice(0, from) + s.slice(from + token.length)
        const to = Math.min(s.length, Math.max(0, at + (from < at ? -token.length : 0)))
        s = s.slice(0, to) + token + s.slice(to)
      }
    } else if (kind === 7 && uses.length > 1) {
      const [a, b] = [uses[0].token, uses[uses.length - 1].token]
      s = s.replace(a, '\u0001').replace(b, a).replace('\u0001', b)
    } else if (kind === 8 && uses.length) {
      const token = r.pick(uses).token
      s = s.replace(token, r.pick([token.slice(0, -1), `${token}A`, `${prefix}${'z'.repeat(8)}`, token.toUpperCase(), `${token}${token}`]))
    } else if (kind === 9) {
      s = s.replace('<meta charset="utf-8">', r.pick(['<meta charset="iso-2022-jp">', '<meta charset="utf-16">', '', '<meta charset="utf-7">', '<meta charset="shift_jis">']))
    } else if (kind === 10) {
      // a quote-style change near the position
      const q = s.indexOf('"', at)
      if (q >= 0) s = s.slice(0, q) + r.pick(["'", '', '`']) + s.slice(q + 1)
    }
  }
  return s
}
