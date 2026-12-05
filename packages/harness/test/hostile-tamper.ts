// E8's attacks on the token scheme, as edits of a real skeleton: what a bug in the serializer or
// the replacer, or a hostile edit between the steps, would leave in the bytes. The packer has no
// hook to change its own skeleton, so these go to the verifier as raw bytes with the intended tree
// of the untouched skeleton. The packer's anchored token check (the other layer) is tested in core.
import { encodeUtf8, type VerifyFailure } from '@packmein/core'
import { type Raw, REMOTE } from './hostile-bad-files.ts'
import { documentOf, el, frameOf, records, resourceItems } from './hostile-build.ts'
import type { Skeleton } from './hostile-run.ts'

interface Use {
  token: string
  mediaType: string
}

export interface Tamper {
  topic: string
  name: string
  /** Changes the skeleton's text; `uses` lists the tokens in the order they stand. */
  edit: (html: string, uses: Use[]) => string
  reasons: VerifyFailure[]
  /**
   * Whether the scan alone refuses the edited bytes when the intended tree lists them as written.
   * Where it does not, only the exact tree match (and the packer's anchored check) stands in the way.
   */
  scanAlone: boolean
}

const TOKEN = /data:([a-z]+\/[a-z0-9+.-]+);base64,(pm[0-9a-f]{32}[0-9a-z]{8})/g

function usesOf(html: string): Use[] {
  return [...html.matchAll(TOKEN)].map((found) => ({
    mediaType: found[1] ?? '',
    token: found[2] ?? '',
  }))
}

const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4])
const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 5, 6, 7, 8])

/** A page with two images and so two tokens, the shape of E8's attack page. */
export function tokenPage() {
  const body = [
    el('p', {}, 'before'),
    el('img', { src: { resource: 'r1' }, alt: 'x' }),
    el('img', { src: { resource: 'r2' } }),
    el('p', {}, 'after'),
  ]
  return records(
    documentOf(body),
    ...resourceItems('r1', 'image/png', PNG),
    ...resourceItems('r2', 'image/jpeg', JPEG),
  )
}

const dataOf = (use: Use) => `data:${use.mediaType};base64,${use.token}`
const intoBody = (html: string, fragment: string) => html.replace('</body>', `${fragment}</body>`)
/** Takes the token out and leaves a valid address, so that only the moved token is wrong. */
const without = (html: string, use: Use) => html.replace(use.token, 'AAAA')
function useAt(uses: Use[], index: number): Use {
  const use = uses[index]
  if (!use)
    throw new Error(`attack setup: the skeleton has ${uses.length} tokens, not ${index + 1}`)
  return use
}
const first = (uses: Use[]): Use => useAt(uses, 0)
const second = (uses: Use[]): Use => useAt(uses, 1)

/** E8's 28 token attacks. Every one changes what a parser reads or what the scan sees. */
type Edit = Tamper['edit']

const TOKEN_EDITS: [string, Edit][] = [
  ['lost: token deleted', (h, u) => h.replace(first(u).token, '')],
  ['lost: whole attribute deleted', (h, u) => h.replace(` src="${dataOf(first(u))}"`, '')],
  [
    'lost: shortened by one character',
    (h, u) => h.replace(first(u).token, first(u).token.slice(0, -1)),
  ],
  ['lost: second use deleted', (h, u) => h.replace(` src="${dataOf(second(u))}"`, '')],
  [
    'repeated: token also in an alt attribute',
    (h, u) => h.replace('alt="x"', `alt="${first(u).token}"`),
  ],
  ['repeated: token also in body text', (h, u) => intoBody(h, first(u).token)],
  ['repeated: token in a second img src', (h, u) => intoBody(h, `<img src="${dataOf(first(u))}">`)],
  [
    'repeated: token twice in one value',
    (h, u) => h.replace(first(u).token, first(u).token + first(u).token),
  ],
  [
    'repeated: element duplicated whole',
    (h, u) => {
      const image = `<img src="${dataOf(first(u))}" alt="x">`
      return h.replace(image, image + image)
    },
  ],
  [
    'moved: token from src into alt',
    (h, u) =>
      h.replace(
        `src="${dataOf(first(u))}" alt="x"`,
        `src="data:image/png;base64,AAAA" alt="${first(u).token}"`,
      ),
  ],
  ['moved: token into body text', (h, u) => intoBody(without(h, first(u)), first(u).token)],
  [
    'moved: token into a comment',
    (h, u) => intoBody(without(h, first(u)), `<!--${first(u).token}-->`),
  ],
  [
    'moved: token into an attribute name',
    (h, u) =>
      h.replace(
        `src="${dataOf(first(u))}"`,
        `src="data:image/png;base64,AAAA" ${first(u).token}="x"`,
      ),
  ],
  [
    'moved: token into an element name',
    (h, u) => intoBody(without(h, first(u)), `<b${first(u).token}>x</b>`),
  ],
  [
    'moved: token into a style element',
    (h, u) => intoBody(without(h, first(u)), `<style>p{background:url(${first(u).token})}</style>`),
  ],
  [
    'moved: token into a url() with the full data address',
    (h, u) =>
      intoBody(without(h, first(u)), `<style>p{background:url(${dataOf(first(u))})}</style>`),
  ],
  [
    'moved: token into href',
    (h, u) => intoBody(without(h, first(u)), `<a href="${first(u).token}">x</a>`),
  ],
  [
    'moved: token into src without the data: prefix',
    (h, u) => h.replace(dataOf(first(u)), first(u).token),
  ],
  [
    'moved: token into an iframe src with data:text/html',
    (h, u) =>
      intoBody(
        h.replace(`<img src="${dataOf(first(u))}" alt="x">`, ''),
        `<iframe sandbox="" src="data:text/html;base64,${first(u).token}"></iframe>`,
      ),
  ],
  [
    'moved: token into the head meta content',
    (h, u) => without(h, first(u)).replace('content="off"', `content="${first(u).token}"`),
  ],
  [
    'swapped: two tokens exchange places',
    (h, u) =>
      h
        .replace(first(u).token, '@@')
        .replace(second(u).token, first(u).token)
        .replace('@@', second(u).token),
  ],
  [
    'retyped: media type changed to image/svg+xml',
    (h, u) => h.replace(dataOf(first(u)), `data:image/svg+xml;base64,${first(u).token}`),
  ],
  [
    'retyped: media type changed to text/html',
    (h, u) => h.replace(dataOf(first(u)), `data:text/html;base64,${first(u).token}`),
  ],
  [
    'extended: one character after the token',
    (h, u) => h.replace(first(u).token, `${first(u).token}A`),
  ],
  [
    'extended: a handler after the token',
    (h, u) => h.replace(`${first(u).token}"`, `${first(u).token}" onerror="x()"`),
  ],
  ['unknown token in body text', (h, u) => intoBody(h, first(u).token.replace(/.$/, 'z'))],
  [
    'unknown token in an attribute',
    (h, u) => h.replace('alt="x"', `alt="${first(u).token.replace(/.$/, 'z')}"`),
  ],
  [
    'token inside the first 1,024 bytes',
    (h, u) =>
      h
        .replace('<html', `<html title="${first(u).token}"`)
        .replace(`src="${dataOf(first(u))}"`, 'src="data:image/png;base64,AAAA"'),
  ],
]

const SCAN_ALONE = new Set([
  'lost: token deleted',
  'moved: token into a style element',
  'moved: token into a url() with the full data address',
  'moved: token into href',
  'moved: token into src without the data: prefix',
  'moved: token into an iframe src with data:text/html',
  'moved: token into the head meta content',
  'retyped: media type changed to image/svg+xml',
  'retyped: media type changed to text/html',
  'extended: a handler after the token',
])

export const TOKEN_ATTACKS: Tamper[] = TOKEN_EDITS.map(([name, edit]) => ({
  topic: 'token attacks',
  name,
  edit,
  reasons: ['mismatch', 'violation'],
  scanAlone: SCAN_ALONE.has(name),
}))

const A300 = 'A'.repeat(300)
const BYPASS_1 = `<iframe sandbox="" srcdoc="<a=;base64,${A300}/onmouseover=x()>hi">`
const BYPASS_2 = `<a=;base64,${A300}/onclick=x()>hi</a=><p><b title=";base64,${A300}">1</p>2`

/** E4's two inputs as raw bytes, with a handler that a parser reads after a 300-letter run. */
const E4_EDITS: [string, Edit][] = [
  ['bypass 1 raw in the skeleton', (h) => intoBody(h, BYPASS_1)],
  ['bypass 2 raw in the skeleton', (h) => intoBody(h, BYPASS_2)],
  [
    'bypass 1 with the token as the tag name',
    (h, u) =>
      intoBody(h, `<iframe sandbox="" srcdoc="<a=;base64,${first(u).token}/onmouseover=x()>hi">`),
  ],
  [
    'bypass 2 with the token as the tag name',
    (h, u) =>
      intoBody(
        h,
        `<a=;base64,${first(u).token}/onclick=x()>hi</a=><p><b title=";base64,${A300}">1</p>2`,
      ),
  ],
  [
    'bypass with the real token moved into the tag name',
    (h, u) =>
      intoBody(
        h.replace(dataOf(first(u)), 'data:image/png;base64,AAAA'),
        `<a=;base64,${first(u).token}/onclick=x()>hi</a=>`,
      ),
  ],
  [
    'token in an unquoted attribute, then a slash and a handler',
    (h, u) => h.replace(`src="${dataOf(first(u))}"`, `src=${dataOf(first(u))}/onerror=x()`),
  ],
  [
    'token in an unquoted attribute, then a handler after a space',
    (h, u) => h.replace(`src="${dataOf(first(u))}"`, `src=${dataOf(first(u))} onerror=x()`),
  ],
]

export const E4_SKELETONS: Tamper[] = E4_EDITS.map(([name, edit]) => ({
  topic: 'E4 skeletons',
  name,
  edit,
  reasons: ['mismatch', 'violation'],
  scanAlone: true,
}))

const AFTER_REVIEW_EDITS: [string, Edit][] = [
  [
    'token right after "&#" in body text',
    (h, u) => intoBody(without(h, first(u)), `&#${first(u).token}`),
  ],
  [
    'token right after "&amp" in body text',
    (h, u) => intoBody(without(h, first(u)), `&amp${first(u).token}`),
  ],
  [
    'token in a textarea',
    (h, u) => intoBody(without(h, first(u)), `<textarea>${first(u).token}</textarea>`),
  ],
]

export const TOKEN_ATTACKS_AFTER_REVIEW: Tamper[] = AFTER_REVIEW_EDITS.map(([name, edit]) => ({
  topic: 'token attacks',
  name,
  edit,
  reasons: ['mismatch'],
  scanAlone: false,
}))

/** A page with one frame that holds an image, so a skeleton has a token inside a `srcdoc`. */
export function framedTokenPage() {
  return records(
    documentOf([frameOf(documentOf([el('p', {}, 'x'), el('img', { src: { resource: 'r1' } })]))]),
    ...resourceItems('r1', 'image/png', PNG),
  )
}

const INNER_END = '&lt;/body&gt;'
const SRCDOC_EDITS: [string, Edit, VerifyFailure[]][] = [
  [
    'extra srcdoc inserted below the intended depth',
    (h) =>
      h.replace(
        INNER_END,
        `&lt;iframe sandbox=&quot;&quot; srcdoc=&quot;&amp;lt;img src=x onerror=1&amp;gt;&quot;&gt;&lt;/iframe&gt;${INNER_END}`,
      ),
    ['mismatch', 'violation'],
  ],
  [
    'handler inside the inner document, raw',
    (h) => h.replace(INNER_END, `&lt;img src=x onerror=1&gt;${INNER_END}`),
    ['violation'],
  ],
  [
    'inner token moved to the inner tag name',
    (h, u) =>
      h
        .replace(`base64,${first(u).token}`, 'base64,AAAA')
        .replace(INNER_END, `&lt;a=;base64,${first(u).token}/onclick=x()&gt;hi${INNER_END}`),
    ['violation'],
  ],
  [
    'quote closed inside the nested escape',
    (h, u) =>
      h.replace(
        `${first(u).token}&quot;`,
        `${first(u).token}&amp;quot; onerror=&amp;quot;x()&amp;quot;`,
      ),
    ['mismatch'],
  ],
]

export const SRCDOC_ATTACKS: Tamper[] = SRCDOC_EDITS.map(([name, edit, reasons]) => ({
  topic: 'srcdoc tampering',
  name,
  edit,
  reasons,
  scanAlone: reasons.includes('violation'),
}))

export function tampered(skeleton: Skeleton, attack: Tamper): Raw {
  if (usesOf(skeleton.html).length === 0)
    throw new Error(`${attack.name}: the skeleton has no token`)
  return {
    bytes: encodeUtf8(attack.edit(skeleton.html, usesOf(skeleton.html))),
    tree: skeleton.tree,
  }
}

/** What a serializer with a hole would write: an address that carries markup in a slot that loads it. */
const SCRIPT_PAGE = `<script>fetch("${REMOTE}/h")</script>`
const markupAddress = (type: string) =>
  `data:${type};base64,${Buffer.from(SCRIPT_PAGE).toString('base64')}`

interface Poisoned {
  name: string
  fragment: string
  /** Chrome compiles or requests something when the file is opened, as opposed to a finding of the static scan alone. */
  runs: boolean
  /** The rule that refuses it, as the verifier's detail words it. */
  rule: RegExp
}

export const POISONED: Poisoned[] = [
  {
    name: 'poisoned-iframe-src-text-html-without-sandbox',
    fragment: `<iframe src="${markupAddress('text/html')}"></iframe>`,
    runs: true,
    rule: /sandbox/,
  },
  {
    // The sandbox stops its script, so only the rule on the address stands between the file and a page of markup.
    name: 'poisoned-iframe-src-text-html-sandboxed',
    fragment: `<iframe sandbox="" src="${markupAddress('text/html')}"></iframe>`,
    runs: false,
    rule: /loads/,
  },
  {
    name: 'poisoned-object-data-text-html',
    fragment: `<object data="${markupAddress('text/html')}"></object>`,
    runs: true,
    rule: /<object>/,
  },
  {
    name: 'poisoned-embed-src-svg',
    fragment: `<embed src="${markupAddress('image/svg+xml')}">`,
    runs: false,
    rule: /<embed>/,
  },
  {
    name: 'poisoned-img-src-text-html',
    fragment: `<img src="${markupAddress('text/html')}">`,
    runs: false,
    rule: /loads/,
  },
]
