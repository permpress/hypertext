// Byte strings that the serializer never writes: planted faults, E2's review inputs and the places
// where Chrome and `parse5` disagree. Each goes to the verifier as raw bytes with the tree of the
// clean page it would have been without the fault, so a clean tree cannot make every file fail
// for the wrong reason.
import type { TreeDocument, VerifyFailure } from '@packmein/core'
import { encodeUtf8 } from '@packmein/core'
import type { ChromeSession } from '../src/in-chrome.ts'
import { documentOf, el, records } from './hostile-build.ts'
import { PWN } from './hostile-cases.ts'
import { readTree, type Skeleton, skeletonOf } from './hostile-run.ts'

export interface RawCase {
  topic: string
  name: string
  /** The skeleton of a clean page, which the case may change and compare with. */
  make: (clean: Skeleton, session: ChromeSession) => Promise<Raw> | Raw
  /** Which refusals count: the case fails if the verifier answers otherwise. */
  reasons: VerifyFailure[]
  /** The file, with its policy removed, shows this when Chrome loads it. Left out when it is not claimed. */
  loadsActive?: boolean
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

const into = (clean: Skeleton, marker: string, fragment: string): Raw => ({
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
  make: (clean) => into(clean, marker, fragment),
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
  planted(
    'planted-srcdoc-image',
    `<iframe sandbox srcdoc="&lt;img src=${REMOTE}/sd&gt;"></iframe>`,
    ['violation', 'mismatch'],
  ),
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

const SVG_STYLE_IN_SELECT = `<select><svg><style><a style="x</style><img src=${REMOTE}/x>"></a></style></svg></select>`
const SVG_MASK_IN_SELECT = `<select><svg><mask style="mask:url(${REMOTE}/m)"></mask><rect cursor="url(${REMOTE}/c)"/></svg></select>`
const ESCAPED_ATTRIBUTE = '\u001b$B\u001b(B" onmouseover="x()'

export const REVIEW_INPUTS: RawCase[] = [
  {
    topic: 'review inputs',
    name: 'review-svg-style-split-in-select',
    make: (clean) => into(clean, BODY_END, SVG_STYLE_IN_SELECT),
    reasons: ['violation', 'mismatch'],
  },
  {
    topic: 'review inputs',
    name: 'review-svg-style-split-in-select-in-srcdoc',
    make: (clean) =>
      into(
        clean,
        BODY_END,
        `<iframe srcdoc="${SVG_STYLE_IN_SELECT.replaceAll('"', '&quot;')}"></iframe>`,
      ),
    reasons: ['violation', 'mismatch'],
  },
  {
    topic: 'review inputs',
    name: 'review-svg-mask-cursor-in-select',
    make: (clean) => into(clean, BODY_END, SVG_MASK_IN_SELECT),
    reasons: ['violation', 'mismatch'],
  },
  {
    topic: 'review inputs',
    name: 'review-iso-2022-jp-declared-first',
    make: async () => {
      const page = await skeletonOf(
        records(documentOf([el('div', { title: ESCAPED_ATTRIBUTE }, CLEAN_TEXT)])),
      )
      return {
        bytes: encodeUtf8(
          page.html.replace('<meta charset="utf-8">', '<meta charset="iso-2022-jp">'),
        ),
        tree: page.tree,
      }
    },
    reasons: ['mismatch'],
    loadsActive: true,
  },
]

/** One input where Chrome 158 and `parse5` 8.1.1 read different trees. */
export interface DifferenceCase {
  name: string
  /** Put in the body of the clean page. */
  markup: string
  /** Changes what Chrome read from the file into the tree a `parse5`-style reader would have intended. */
  asParse5Reads?: (chromeTree: TreeDocument) => void
  /** What the verifier answers when the intended tree lists the markup as Chrome read it. */
  whenListed: VerifyFailure | 'ok'
}

export const DIFFERENCES: DifferenceCase[] = [
  { name: 'select-div-img', markup: SELECT_DIV_IMG, whenListed: 'violation' },
  {
    name: 'select-option-javascript-link',
    markup: '<select><option><a href=javascript:1>x</a></option></select>',
    whenListed: 'violation',
  },
  {
    name: 'select-button-selectedcontent',
    markup: '<select><button><selectedcontent></selectedcontent></button></select>',
    whenListed: 'ok',
  },
  {
    name: 'template-title-tbody',
    markup: '<template><title></title><tbody></tbody></template>',
    whenListed: 'ok',
  },
]

/** The intended tree of a difference case, with the markup omitted (the clean tree) or listed as Chrome reads it. */
export async function differenceTrees(
  session: ChromeSession,
  clean: Skeleton,
  markup: string,
): Promise<{ bytes: Uint8Array; omitted: TreeDocument; listed: TreeDocument }> {
  const html = clean.html.replace(BODY_END, `${markup}${BODY_END}`)
  return { bytes: encodeUtf8(html), omitted: clean.tree, listed: await readTree(session, html) }
}
