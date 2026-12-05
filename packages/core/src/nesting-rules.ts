// What the HTML parser does with a start tag, as far as the three repair classes need it. The
// names are those of the HTML standard's "in body" insertion mode; a table that holds a list and
// a scope that ends too early both leave the parser's reading as it is, and the tree match catches them.
import type { TreeElement } from './tree.ts'

function namesOf(list: string): ReadonlySet<string> {
  return new Set(list.split(' '))
}

const HEADINGS = namesOf('h1 h2 h3 h4 h5 h6')

/** Start tags that close an open `p` when it is in button scope. */
export const CLOSES_P = namesOf(
  `${[...HEADINGS].join(' ')} address article aside blockquote center details dialog dir div dl ` +
    'fieldset figcaption figure footer form header hgroup hr li listing main menu nav ol p ' +
    'plaintext pre search section summary table ul xmp dd dt',
)

/** Elements that end "button scope": a `p` or `button` above one of them is not closed by what stands below it. */
export const BUTTON_SCOPE_LIMITS = namesOf(
  'applet caption html marquee object table td template th button',
)

export const TABLE_STRUCTURE = namesOf('table thead tbody tfoot tr')

/** Elements that put a marker in the list of active formatting elements, so an `a` above one stays open. */
const FORMATTING_MARKERS = namesOf('applet caption html marquee object td template th')

/** "Special" elements: the search for an open `li`, `dd` or `dt` stops at one, except `address`, `div` and `p`. */
const SPECIAL = namesOf(
  `${[...HEADINGS].join(' ')} address applet area article aside base basefont bgsound blockquote ` +
    'body br button caption center col colgroup dd details dir div dl dt embed fieldset ' +
    'figcaption figure footer form frame frameset head header hgroup hr html iframe img input ' +
    'keygen li link listing main marquee menu meta nav noembed noframes noscript object ol p ' +
    'param plaintext pre script search section select source style summary table tbody td ' +
    'template textarea tfoot th thead title tr track ul wbr xmp',
)
const PASSED_BY_LIST_ITEMS = namesOf('address div p')

/** The open elements above a node, outermost first, as its ancestors stand in the document. */
export type Ancestors = readonly TreeElement[]

/** Whether an element named in `names` is open above, looking from the nearest and only until one named in `limits`. */
export function isOpenAbove(
  ancestors: Ancestors,
  names: ReadonlySet<string>,
  limits: ReadonlySet<string>,
): boolean {
  for (let at = ancestors.length - 1; at >= 0; at -= 1) {
    const { name } = ancestors[at] as TreeElement
    if (names.has(name)) return true
    if (limits.has(name)) return false
  }
  return false
}

/** Whether a start tag for a list item (`li`, or `dd` and `dt`) closes an open item of its family. */
function closesOpenItem(ancestors: Ancestors, family: ReadonlySet<string>): boolean {
  for (let at = ancestors.length - 1; at >= 0; at -= 1) {
    const { name } = ancestors[at] as TreeElement
    if (family.has(name)) return true
    if (SPECIAL.has(name) && !PASSED_BY_LIST_ITEMS.has(name)) return false
  }
  return false
}

export const P_ELEMENTS = namesOf('p')

const ANCHORS = namesOf('a')
const FORMS = namesOf('form')
const BUTTONS = namesOf('button')
const TEMPLATES = namesOf('template')
const LIST_ITEMS = namesOf('li')
const TERMS_AND_DEFINITIONS = namesOf('dd dt')

type NestingTest = (ancestors: Ancestors) => boolean

/**
 * For each name, whether a start tag with that name, below `ancestors`, closes
 * an element of its own kind or is ignored because one is open: the third class of repair.
 */
export const NESTS_IN_ITSELF: ReadonlyMap<string, NestingTest> = new Map<string, NestingTest>([
  ['a', (above) => isOpenAbove(above, ANCHORS, FORMATTING_MARKERS)],
  ['form', (above) => isOpenAbove(above, FORMS, TEMPLATES)],
  ['button', (above) => isOpenAbove(above, BUTTONS, BUTTON_SCOPE_LIMITS)],
  ['li', (above) => closesOpenItem(above, LIST_ITEMS)],
  ['dd', (above) => closesOpenItem(above, TERMS_AND_DEFINITIONS)],
  ['dt', (above) => closesOpenItem(above, TERMS_AND_DEFINITIONS)],
  ['option', (above) => above.at(-1)?.name === 'option'],
  ['rt', (above) => above.at(-1)?.name === 'rt'],
  ...[...HEADINGS].map((name): [string, NestingTest] => [
    name,
    (above) => HEADINGS.has(above.at(-1)?.name ?? ''),
  ]),
])
