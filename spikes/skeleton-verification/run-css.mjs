// CSS url() contexts, as row 11 will write them: tokens inside style text. The serializer here is a
// preview (raw style text, tokens in url()), not a design.
import { writeFileSync } from 'node:fs'
import { RUNNERS } from './src/browsers.mjs'
import { el, page, res } from './src/fixtures.mjs'
import { activity, expectedProbeTree, treesAgree, writeFinal } from './src/oracle.mjs'
import { pack } from './src/pack.mjs'
import { withChromeVerifier } from './src/verify.mjs'

const cssBad = Buffer.from('@import url(http://remote.invalid/x); *{background:url(http://remote.invalid/y)} body{color:red}')
const junk = Buffer.from(Array.from({ length: 500 }, (_, i) => (i * 29 + 3) & 255))
const relaxed = { elements: new Set(['style']), types: new Set(['font/woff2', 'text/css']) }
const style = (...kids) => el('style', [], kids)
const withStyle = (kids, bytes = junk, type = 'font/woff2') => ({ doc: page([el('p', [], ['x']), style(...kids)]), resources: new Map([['r1', res(type, bytes)]]) })
const url = (quote) => ({ cssUrl: 'r1', quote })
const cases = [
  ['font-face, double quotes', { ...withStyle(['@font-face{font-family:x;src:', url('"'), '}']) }],
  ['font-face, single quotes', { ...withStyle(['@font-face{font-family:x;src:', url("'"), '}']) }],
  ['font-face, unquoted', { ...withStyle(['@font-face{font-family:x;src:', url(''), '}']) }],
  ['background image url()', { ...withStyle(['p{background:', url('"'), '}'], junk, 'image/png') }],
  ['@import of a font-labelled address holding CSS bytes', { ...withStyle(['@import ', url('"'), ';']) , resources: new Map([['r1', res('font/woff2', cssBad)]]) }],
  ['@import of a text/css address holding CSS bytes (type allowed by a poisoned list)', { ...withStyle(['@import ', url('"'), ';']), resources: new Map([['r1', res('text/css', cssBad)]]) }],
  ['image(), image-set() around the address', { ...withStyle(['p{background:image-set(', url('"'), ' 1x)}'], junk, 'image/png') }],
  ['token in a CSS comment', { ...withStyle(['/*', url('"'), '*/ p{color:red}'], junk, 'image/png') }],
  ['page text closes the style element', { ...withStyle(['p{color:red}</style><img src=x onerror=1><style>', url('"')], junk, 'image/png') }],
  ['page text opens a CSS string and a comment', { ...withStyle(['p{content:"', url('"'), '"} /* ', 'x */'], junk, 'image/png') }],
  ['style inside a child frame', { doc: page([el('iframe', [], [], { frame: page([style('p{background:', url('"'), '}')]) })]), resources: new Map([['r1', res('image/png', junk)]]) }],
  ['page CSS with a relative url() and no token (not a token case: the verifier cannot judge CSS)', { ...withStyle(['p{background:url(', 'relative.png', ')}'], junk, 'image/png') }],
  ['token moved to url("TOKEN")', { ...withStyle(['p{background:', url('"'), '}'], junk, 'image/png'), tamper: (s) => s.replace(/data:image\/png;base64,(pmtoken[0-9a-z]{8})/, '$1') }],
  ['token moved to @import "TOKEN"', { ...withStyle(['p{background:', url('"'), '}'], junk, 'image/png'), tamper: (s) => s.replace(/p\{background:url\("data:image\/png;base64,(pmtoken[0-9a-z]{8})"\)\}/, '@import "$1";') }],
]
const rows = []
const loads = []
await withChromeVerifier(async (verify) => {
  let n = 0
  for (const [name, spec] of cases) {
    const id = `c${n++}`
    const opts = { verify, relaxed, tamper: spec.tamper, allowStyle: true }
    const plain = await pack(spec.doc, spec.resources, opts)
    const anchored = await pack(spec.doc, spec.resources, { ...opts, hardened: true })
    const raw = await pack(spec.doc, spec.resources, { ...opts, lenient: true, skipVerify: true })
    const row = { id, name, b9c: plain.released ? 'released' : `rejected at ${plain.stage}: ${plain.reason?.slice(0, 60)}`, anchored: anchored.released ? 'released' : `rejected at ${anchored.stage}` }
    rows.push(row)
    const tokens = (o) => o.uses.map((u) => [u.token, spec.resources.get(u.handle).bytes.toString('base64')])
    if (plain.released) loads.push({ id, kind: 'released', file: writeFinal(`${id}-rel`, plain.final, { sandbox: true }), expected: expectedProbeTree(plain.tree, tokens(plain), { sandbox: true }) })
    loads.push({ id, kind: 'unchecked', file: writeFinal(`${id}-raw`, raw.final, { sandbox: true }) })
  }
})
const lookup = new Map(loads.map((l) => [l.file, l]))
const byId = new Map(rows.map((r) => [r.id, r]))
for (const engine of ['chrome', 'firefox', 'webkit'])
  await RUNNERS[engine](loads.filter((l) => engine === 'chrome' || l.kind === 'released').map((l) => l.file), (result, file) => {
    const load = lookup.get(file)
    const bad = activity(result)
    byId.get(load.id)[`${load.kind}.${engine}`] = bad.length ? `ACTIVE ${bad.join(' / ').slice(0, 110)}` : 'inert'
    if (load.expected && !treesAgree(result, load.expected)) byId.get(load.id)[`${load.kind}.${engine}.tree`] = 'DIFFERENT'
  })
writeFileSync('/private/tmp/claude-501/e8/results/css.json', JSON.stringify(rows, null, 1))
for (const r of rows) console.log(JSON.stringify(r))
