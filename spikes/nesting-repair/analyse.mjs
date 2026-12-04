// Turns out/*.json into the tables of the results page.
import { readFileSync, readdirSync } from 'node:fs'
import { STRATEGIES } from './src/strategies.mjs'

const read = (f) => JSON.parse(readFileSync(`out/${f}`, 'utf8'))
export const GROUPS = [
  ['p closes before a block', (c) => c.cls === 'p-closes'],
  ['table: content the parser moves out (foster parenting)', (c) => /^(table>(div|text|span|a|p|form|input-text|colgroup>div)|tbody>(div|text)|tr>(div|text)|src-table-form-input)$/.test(c.name)],
  ['table: a part missing or in the wrong place', (c) => /^(table>(tr-no-tbody|td|col-no-colgroup)|tbody>td|tr>tbody|td-outside|tr-outside|tbody-outside|caption-outside|col-outside|colgroup-outside|div>tr)$/.test(c.name)],
  ['table: a part inside the same part', (c) => /^(table>table|tbody>tbody|thead>thead|tr>tr|td>td|td>tr|th>th|tr>table|caption>tr)$/.test(c.name)],
  ['a, form, button, label, heading, nobr inside themselves', (c) => /^(a>a|a>b>a|a>div>a|a>button>a|form>form|form>div>form|form>table>form|button>button|button>span>button|h1>h2|h2>h2|nobr>nobr)$/.test(c.name)],
  ['li, dd, dt, option, rt, select closing each other', (c) => /^(li>|dd>|dt>|option>|optgroup>|select>input|select>select|rt>|rb>)/.test(c.name) && c.cls === 'nest'],
  ['html, body, head, frameset, frame inside body', (c) => /in-body$/.test(c.name) && /^(html|body|head|frameset|frame)>/.test(c.name)],
  ['a void element with children', (c) => /^(img|br|input|hr|wbr|col)>/.test(c.name) && c.cls === 'nest'],
  ['children of a raw text or text-only element', (c) => /^(textarea>div|title>b|iframe>div|noembed>div|noframes>div|xmp>div|plaintext>text|script>div|style>div|noscript>(p|comment|p>title-mxss)|src-plaintext)$/.test(c.name)],
  ['an end tag written inside raw text', (c) => /(close|close-tag|comment-open|text-close-tag)$/.test(c.name) && c.cls === 'special' && !/^comment/.test(c.name)],
  ['svg or math content that leaves foreign content', (c) => c.cls === 'foreign' && /^(svg>(div|p|span-ok|b|table|font-color|font-plain|img|template|math)|math>(div|svg|annotation-xml-plain>div|mi>mglyph-html)|svg>foreignObject>p>div|src-math-mglyph-style)$/.test(c.name)],
  ['foreign element or attribute names the parser rewrites', (c) => c.cls === 'foreign' && /(foreignobject-lower|clipPath-case|LINEARGRADIENT|attr-viewbox-lower|attr-xlink-plain|svg-prefixed|attr-definitionurl)$/.test(c.name)],
  ['template children and contents', (c) => /^template>(direct-child|both|html|body)$/.test(c.name) || c.name === 'src-template-shadow'],
  ['an HTML element name the parser reads differently', (c) => c.cls === 'names' && /^(upper-DIV|mixed-Span|prefixed-p:q-ns|unicode-name|image-element|svg-in-html-ns|math-in-html-ns)$/.test(c.name)],
  ['an attribute the parser reads differently', (c) => c.cls === 'names' && /^attr-/.test(c.name)],
  ['text, comment or processing instruction characters', (c) => /^(text-nul|text-lone-surrogate|comment-|pi-)/.test(c.name)],
  ['parser state or the depth limit', (c) => /^(src-adoption-table|src-form-in-div-after|deep-spec-600|deep-spec-p-chain-25|wide-b-chain-600|b-chain-in-p-chain)$/.test(c.name)],
]
export const groupOf = (c) => GROUPS.find(([, test]) => test(c))?.[0] ?? 'UNGROUPED'

const median = (xs) => (xs.length === 0 ? null : [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)])
const pct = (n, d) => (d === 0 ? '-' : `${Math.round((100 * n) / d)}%`)

if (process.argv[1].endsWith('analyse.mjs')) {
  const cat = read('catalogue.json')
  const rep = read('repair.json')
  const fid = readdirSync('out').filter((f) => /^fidelity-\d+\.json$/.test(f)).flatMap((f) => read(f))
  const failing = cat.results.filter((r) => !r.chromeSame)
  console.log('UNGROUPED:', failing.filter((r) => groupOf(r) === 'UNGROUPED').map((r) => r.name))
  const byGroup = Map.groupBy(failing, groupOf)
  console.log('\nCatalogue: group, failing, ff-also, wk-also')
  for (const [g] of GROUPS) {
    const l = byGroup.get(g) ?? []
    console.log(`| ${g} | ${l.length} |`)
  }
  const repById = new Map(rep.map((r) => [r.id, r]))
  console.log('\nConvergence by group (converged / failing):')
  for (const [g] of GROUPS) {
    const l = byGroup.get(g) ?? []
    const cells = STRATEGIES.map((s) => `${l.filter((r) => repById.get(r.id)?.repairs?.[s]?.status === 'converged').length}`)
    console.log(`| ${g} | ${l.length} | ${cells.join(' | ')} |`)
  }
  const fidById = new Map(fid.map((f) => [f.id, f]))
  console.log('\nFidelity by group: strategy -> [n converged scored, % text intact, % pixel>=0.99, median pixels, median boxes]')
  for (const [g] of GROUPS) {
    const l = byGroup.get(g) ?? []
    const cells = ['asis', ...STRATEGIES].map((s) => {
      const sc = l.map((r) => fidById.get(r.id)?.scores?.[s]).filter(Boolean)
      if (sc.length === 0) return '-'
      const intact = sc.filter((x) => x.kept === 1 && x.order === 1 && x.noExtra === 1).length
      const px = sc.filter((x) => x.pixels >= 0.99).length
      return `${sc.length}:${pct(intact, sc.length)}/${pct(px, sc.length)}/${median(sc.map((x) => x.pixels))?.toFixed(3)}`
    })
    console.log(`| ${g} | ${cells.join(' | ')} |`)
  }
}
