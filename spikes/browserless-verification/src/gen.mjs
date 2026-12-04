// Seeded generators: hostile page models for the writer, markup soup, and byte mutations.
import { HOSTILE_STRINGS } from './cases.mjs'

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
  return { next, int, pick, chance: (p) => next() < p }
}

const IN_FORM = 'img img img div p span a em strong b i u s code small sub sup mark abbr cite br img hr h1 h2 h3 h4 h5 h6 pre ul ol li table thead tbody tfoot tr td th blockquote section article nav header footer main aside'.split(' ')
const OUT_OF_FORM = 'script style iframe svg math select option template noscript textarea form input button link base meta title body html object embed video audio canvas details summary dialog image marquee plaintext xmp noembed noframes frameset x-y'.split(' ')
const ATTRS = 'id class lang dir title href src alt width height colspan rowspan start style onclick onerror onload onmouseover srcdoc name type value action formaction ping integrity slot is popover contenteditable xlink:href xmlns shadowrootmode'.split(' ')
const WORDS = ['x', 'hello', 'a b', '#top', 'https://example.org/p?q=1&r=2', '1', '10', 'ltr', 'en-GB', 'main', 'my-class other', 'http://e7-sink.test/x', 'data:text/html,<p>', 'ONERROR']

export function randomPage(seed) {
  const r = rng(seed)
  const hostile = r.chance(0.5)
  const text = () => (r.chance(0.35) ? r.pick(HOSTILE_STRINGS) : r.chance(0.5) ? r.pick(WORDS) : 'text ' + r.int(100))
  const node = (depth) => {
    if (depth > 5 || r.chance(0.25)) return text()
    const tag = hostile && r.chance(0.2) ? r.pick(OUT_OF_FORM) : r.pick(IN_FORM)
    const attrs = {}
    for (let i = r.int(4); i > 0; i--) {
      const name = r.pick(ATTRS)
      attrs[name] = name === 'src' && r.chance(0.7) ? { resource: r.pick(['img-png', 'img-gif', 'img-jpeg', 'img-webp', 'font', 'missing']) } : r.chance(0.4) ? text() : r.pick(WORDS)
    }
    const kids = []
    for (let i = r.int(4); i > 0; i--) kids.push(node(depth + 1))
    return { tag, attrs, kids }
  }
  const css = []
  for (let i = r.int(4); i > 0; i--) {
    const sel = () => r.pick(['p', 'div > p', 'a:hover', '.x', '#y', 'ul li', 'p,div', 'a[href]', '*', 'x-y', 'p::before', 'a:not(.b)', ':root', 'p ~ p', 'body'])
    if (r.chance(0.15)) css.push({ fontFace: { family: r.pick(['Face', 'a"b', 'x'.repeat(50)]), resource: r.pick(['font', 'img-png', 'missing']) } })
    else
      css.push({
        selectors: [sel(), ...(r.chance(0.3) ? [sel()] : [])],
        decls: Array.from({ length: 1 + r.int(3) }, () => [
          r.pick(['color', 'margin', 'background-image', 'background', 'content', 'font-family', 'width', 'cursor', 'padding']),
          r.chance(0.2) ? { resource: r.pick(['img-png', 'font']) } : r.pick(['red', '#fff', '1px solid red', 'url(http://e7-sink.test/c)', '"x"', '"A", serif', 'var(--x)', '10px', '1.5', '0.5em', '-1.25px', '2.0', 'rgb(1,2,3)', 'u\\72l(x)', 'x;}p{y:z']),
        ]),
      })
  }
  return { title: r.chance(0.5) ? text() : undefined, css: r.chance(0.5) ? css : [], body: Array.from({ length: 1 + r.int(6) }, () => node(0)) }
}

const TOKENS = [
  '<', '>', '</', '/>', '"', "'", '&', '&amp;', '&#60;', '&lt;', ';', '=', ' ', '\n', '\r', '\t', '\u0000', '\u001b', '\u007f', '﻿', '\u{10ffff}', '\ud800',
  '<script>', '</script>', '<style>', '</style>', '<img src=x onerror=1>', '<svg>', '<math>', '<select>', '<template>', '<iframe srcdoc="', '<noscript>', '<textarea>', '<!--', '-->', '<![CDATA[',
  ' onerror="1"', ' onclick=1', ' style="x"', ' srcdoc="x"', ' href="javascript:1"', ' ID="x"', 'javascript:', 'http://e7-sink.test/m', 'data:text/html,', '\\72 l', 'url(', '@import', 'expression(',
  '<p>', '</p>', '<div>', '</div>', '<a href="#x">', '</a>', '<b>', '</b>', '<table>', '<tr>', '<td>', '<li>', '<br>', '<br/>', '<pre>', '\n', 'PM-', '-0', ';base64,',
]

/** One random change to `bytes` (a Buffer). */
export function mutate(bytes, r, from = 0) {
  const buffer = Buffer.from(bytes)
  const at = from + r.int(buffer.length + 1 - from)
  const op = r.int(9)
  const token = () => Buffer.from(r.pick(TOKENS))
  switch (op) {
    case 0: // overwrite one byte with a random byte
      if (buffer.length) buffer[at % buffer.length] = r.int(256)
      return buffer
    case 1: // overwrite one byte with an ASCII printable
      if (buffer.length) buffer[at % buffer.length] = 0x20 + r.int(95)
      return buffer
    case 2: // insert a token
      return Buffer.concat([buffer.subarray(0, at), token(), buffer.subarray(at)])
    case 3: // replace a short range with a token
      return Buffer.concat([buffer.subarray(0, at), token(), buffer.subarray(Math.min(buffer.length, at + 1 + r.int(8)))])
    case 4: // delete a range
      return Buffer.concat([buffer.subarray(0, at), buffer.subarray(Math.min(buffer.length, at + 1 + r.int(12)))])
    case 5: { // duplicate a range
      const len = 1 + r.int(40)
      return Buffer.concat([buffer.subarray(0, at), buffer.subarray(at, at + len), buffer.subarray(at)])
    }
    case 6: { // swap two nearby ranges
      const b = Math.min(buffer.length, at + 1 + r.int(30))
      const c = Math.min(buffer.length, b + 1 + r.int(30))
      return Buffer.concat([buffer.subarray(0, at), buffer.subarray(b, c), buffer.subarray(at, b), buffer.subarray(c)])
    }
    case 7: { // flip the case of a letter
      for (let i = at; i < buffer.length; i++) {
        if ((buffer[i] | 32) >= 97 && (buffer[i] | 32) <= 122) {
          buffer[i] ^= 32
          break
        }
      }
      return buffer
    }
    default: // truncate
      return buffer.subarray(0, at)
  }
}

/** Markup soup: random tokens, some well formed, to look for anything the checker lets through. */
export function soup(seed) {
  const r = rng(seed)
  let s = ''
  for (let i = 1 + r.int(25); i > 0; i--) s += r.pick(TOKENS) + (r.chance(0.3) ? r.pick(['x', 'a', 'b1', 'onerror', 'src', 'id']) : '')
  return s
}
