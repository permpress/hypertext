// Byte strings that the serializer never writes: planted faults, E2's review inputs and the places
// where Chrome and `parse5` disagree. Each goes to the verifier as raw bytes with the tree of the
// clean page it would have been without the fault, so a clean tree cannot make every file fail
// for the wrong reason.
import type { TreeDocument, TreeElement, TreeNode, VerifyFailure } from '@packmein/core'
import { encodeUtf8 } from '@packmein/core'
import type { ChromeSession } from '../src/in-chrome.ts'
import { documentOf, el, frameOf, records } from './hostile-build.ts'
import { PWN } from './hostile-cases.ts'
import { readTree, type Skeleton, skeletonOf } from './hostile-run.ts'

export interface RawCase {
  topic: string
  name: string
  /** The skeleton of a clean page, which the case may change and compare with. */
  make: (clean: Skeleton, session: ChromeSession) => Promise<Raw> | Raw
  /** Which refusals count: the case fails if the verifier answers otherwise. */
  reasons: VerifyFailure[]
}

export interface Raw {
  bytes: Uint8Array
  tree: TreeDocument
}

export const REMOTE = 'http://hostile.invalid'
const CLEAN_TEXT = 'a clean page'

/** The page that every fault is planted in: one `div` with text. */
export function cleanSkeleton(): Promise<Skeleton> {
  return skeletonOf(records(documentOf([el('div', {}, CLEAN_TEXT)])))
}

const BODY_END = '</body>'
const HEAD_END = '</head>'

const insertBefore = (clean: Skeleton, marker: string, fragment: string): Raw => ({
  bytes: encodeUtf8(clean.html.replace(marker, `${fragment}${marker}`)),
  tree: clean.tree,
})

const planted = (
  name: string,
  fragment: string,
  reasons: VerifyFailure[],
  marker = BODY_END,
): RawCase => ({
  topic: 'planted bad files',
  name,
  make: (clean) => insertBefore(clean, marker, fragment),
  reasons,
})

const SELECT_DIV_IMG = `<select><div><img src="${REMOTE}/sel" onerror="${PWN}"></div></select>`
const IMG_HANDLER = `<img src="${REMOTE}/ctl" onerror="${PWN}">`

export const PLANTED: RawCase[] = [
  planted('planted-script', `<script>${PWN}</script>`, ['violation']),
  planted('planted-handler', IMG_HANDLER, ['violation']),
  planted('planted-script-url', `<a href=" JaVa&#9;script:${PWN}">x</a>`, ['violation']),
  planted('planted-remote-image', `<img src="${REMOTE}/r">`, ['violation']),
  planted('planted-remote-css', `<style>body{background:u\\72l(${REMOTE}/css)}</style>x`, [
    'violation',
  ]),
  planted('planted-preconnect', `<link rel=preconnect href="${REMOTE}">`, ['violation'], HEAD_END),
  planted(
    'planted-refresh',
    `<meta http-equiv=refresh content="0;url=${REMOTE}/ref">`,
    ['violation'],
    HEAD_END,
  ),
  inFrame('planted-srcdoc-image', `&lt;img src=${REMOTE}/sd&gt;`, 'violation'),
  planted(
    'planted-noscript-mxss',
    `<noscript><p title="</noscript>${IMG_HANDLER.replace(/"/g, '')}">`,
    ['violation'],
  ),
  planted(
    'planted-open-shadow-handler',
    `<div><template shadowrootmode=open>${IMG_HANDLER}</template></div>`,
    ['violation'],
  ),
  planted(
    'planted-closed-shadow-handler',
    `<div><template shadowrootmode=closed>${IMG_HANDLER}</template></div>`,
    ['closed-shadow-root'],
  ),
  planted(
    'planted-svg-set',
    '<svg><a><set attributeName=href to="javascript:console.log(1)" /><text>x</text></a></svg>',
    ['violation'],
  ),
  planted('planted-math-style-breakout', `<math><style>${IMG_HANDLER}`, ['violation']),
  planted('planted-select-div-img', SELECT_DIV_IMG, ['violation']),
  planted(
    'planted-textarea-trick',
    '<textarea><a x="</textarea><select><img src=x onerror=1></select>">',
    ['violation'],
  ),
  {
    // Without the getters, `form.childNodes` is the control, which has no children to scan.
    topic: 'planted bad files',
    name: 'planted-children-hidden-by-a-control-named-childnodes',
    make: async () => {
      const page = await skeletonOf(
        records(documentOf([el('form', {}, el('input', { name: 'childNodes' }))])),
      )
      const html = page.html.replace('</form>', `<img src="${REMOTE}/x" onerror="${PWN}"></form>`)
      return { bytes: encodeUtf8(html), tree: page.tree }
    },
    reasons: ['violation'],
  },
  {
    // Named properties of a document shadow its own: the parsed document's `documentElement`.
    topic: 'planted bad files',
    name: 'planted-handler-beside-a-control-named-documentelement',
    make: async () => {
      const page = await skeletonOf(
        records(documentOf([el('img', { name: 'documentElement', alt: 'x' })])),
      )
      const html = page.html.replace('</body>', `<img src="${REMOTE}/x" onerror="${PWN}"></body>`)
      return { bytes: encodeUtf8(html), tree: page.tree }
    },
    reasons: ['violation'],
  },
  {
    topic: 'planted bad files',
    name: 'planted-handler-hidden-by-a-control-named-attributes',
    make: async () => {
      const page = await skeletonOf(
        records(documentOf([el('form', {}, el('input', { name: 'attributes' }))])),
      )
      return {
        bytes: encodeUtf8(page.html.replace('<form>', `<form onclick="${PWN}">`)),
        tree: page.tree,
      }
    },
    reasons: ['violation'],
  },
]

const escapedOnce = (fragment: string) =>
  fragment
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')

/** A fault inside the `srcdoc` of a frame that the intended tree already holds, so the verifier parses inside it. */
function inFrame(name: string, innerMarkup: string, reason: VerifyFailure): RawCase {
  return {
    topic: 'planted bad files',
    name,
    make: async () => {
      const page = await skeletonOf(
        records(documentOf([frameOf(documentOf([el('div', {}, CLEAN_TEXT)]))])),
      )
      const html = page.html.replace('&lt;/body&gt;', `${innerMarkup}&lt;/body&gt;`)
      return { bytes: encodeUtf8(html), tree: page.tree }
    },
    reasons: [reason],
  }
}

const SVG_STYLE_IN_SELECT = `<select><svg><style><a style="x</style><img src=${REMOTE}/x>"></a></style></svg></select>`
const SVG_MASK_IN_SELECT = `<select><svg><mask style="mask:url(${REMOTE}/m)"></mask><rect cursor="url(${REMOTE}/c)"/></svg></select>`
const ISO_2022_JP_ESCAPE_THEN_HANDLER = '\u001b$B\u001b(B" onmouseover="x()'

export const REVIEW_INPUTS: RawCase[] = [
  {
    topic: 'review inputs',
    name: 'review-svg-style-split-in-select',
    make: (clean) => insertBefore(clean, BODY_END, SVG_STYLE_IN_SELECT),
    reasons: ['violation'],
  },
  {
    ...inFrame(
      'review-svg-style-split-in-select-in-srcdoc',
      escapedOnce(SVG_STYLE_IN_SELECT),
      'violation',
    ),
    topic: 'review inputs',
  },
  {
    topic: 'review inputs',
    name: 'review-svg-mask-cursor-in-select',
    make: (clean) => insertBefore(clean, BODY_END, SVG_MASK_IN_SELECT),
    reasons: ['violation'],
  },
  {
    topic: 'review inputs',
    name: 'review-iso-2022-jp-declared-first',
    make: async () => {
      const page = await skeletonOf(
        records(documentOf([el('div', { title: ISO_2022_JP_ESCAPE_THEN_HANDLER }, CLEAN_TEXT)])),
      )
      return {
        bytes: encodeUtf8(
          page.html.replace('<meta charset="utf-8">', '<meta charset="iso-2022-jp">'),
        ),
        tree: page.tree,
      }
    },
    reasons: ['mismatch'],
  },
  {
    topic: 'review inputs',
    name: 'review-iso-2022-jp-declared-by-an-extra-meta',
    make: (clean) => insertBefore(clean, HEAD_END, '<meta charset="iso-2022-jp">'),
    reasons: ['mismatch'],
  },
  {
    topic: 'review inputs',
    name: 'review-utf-8-byte-order-mark-in-front',
    make: (clean) => ({ bytes: encodeUtf8(`\ufeff${clean.html}`), tree: clean.tree }),
    reasons: ['mismatch', 'encoding'],
  },
  {
    topic: 'review inputs',
    name: 'review-no-doctype-is-quirks-mode',
    make: (clean) => ({
      bytes: encodeUtf8(clean.html.replace('<!doctype html>', '')),
      tree: clean.tree,
    }),
    reasons: ['mismatch'],
  },
]

/** One input where Chrome 158 and `parse5` 8.1.1 read different trees. */
export interface DifferenceCase {
  name: string
  /** Put in the body of the clean page. */
  markup: string
  /** The answer when the intended tree is what `parse5` reads: Chrome's tree without what `parse5` drops. */
  whenParse5Reads: VerifyFailure
  /** The answer when the intended tree lists the markup as Chrome read it. */
  whenListed: VerifyFailure | 'ok'
}

export const DIFFERENCES: DifferenceCase[] = [
  {
    name: 'select-div-img',
    markup: SELECT_DIV_IMG,
    whenParse5Reads: 'violation',
    whenListed: 'violation',
  },
  {
    name: 'select-option-javascript-link',
    markup: '<select><option><a href=javascript:1>x</a></option></select>',
    whenParse5Reads: 'violation',
    whenListed: 'violation',
  },
  {
    name: 'select-button-selectedcontent',
    markup: '<select><button><selectedcontent></selectedcontent></button></select>',
    whenParse5Reads: 'mismatch',
    whenListed: 'ok',
  },
  {
    name: 'template-title-tbody',
    markup: '<template><title></title><tbody></tbody></template>',
    whenParse5Reads: 'mismatch',
    whenListed: 'ok',
  },
]

const TBODY: TreeElement = { namespace: 'html', name: 'tbody', attributes: [], children: [] }

/** Chrome's tree as `parse5` 8.1.1 reads it: no content in a `select`, and a `tbody` that Chrome drops from a `template`. */
function asParse5Reads(node: TreeNode): TreeNode {
  if (typeof node === 'string' || 'comment' in node) return node
  const children = node.name === 'select' ? [] : node.children.map(asParse5Reads)
  const read: TreeElement = { ...node, children }
  if (node.content) read.content = [...node.content.map(asParse5Reads), TBODY]
  return read
}

/** The bytes of the clean page with the markup in its body, and the two intended trees a verifier could be given. */
export async function differenceTrees(
  session: ChromeSession,
  clean: Skeleton,
  markup: string,
): Promise<{ bytes: Uint8Array; parse5Reads: TreeDocument; listed: TreeDocument }> {
  const html = clean.html.replace(BODY_END, `${markup}${BODY_END}`)
  const listed = await readTree(session, html)
  const root = asParse5Reads(listed.root) as TreeElement
  return { bytes: encodeUtf8(html), parse5Reads: { ...listed, root }, listed }
}
