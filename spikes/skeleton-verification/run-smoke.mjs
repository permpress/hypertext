import { writeFileSync } from 'node:fs'
import { withChromeVerifier } from './src/verify.mjs'
import { pack } from './src/pack.mjs'
import { el, page, PNG, res } from './src/fixtures.mjs'
import { expectedProbeTree, writeFinal, activity, treesAgree } from './src/oracle.mjs'
import { inChrome } from './src/browsers.mjs'

const doc = page([
  el('h1', [['id', 'a']], ['Hello <b> & "x"']),
  el('img', [['src', { resource: 'r1' }], ['alt', 'x']]),
  el('div', [], ['light'], { shadow: { mode: 'closed', kids: [el('p', [], ['in shadow']), el('img', [['src', { resource: 'r1' }]])] } }),
  el('iframe', [['id', 'f']], [], { frame: page([el('a', [['href', '#t']], ['jump']), el('img', [['src', { resource: 'r2' }]])]) }),
])
const resources = new Map([['r1', res('image/png')], ['r2', res('image/png')]])
await withChromeVerifier(async (verify) => {
  const out = await pack(doc, resources, { verify })
  console.log(out.released, out.stage, out.reason, out.losses, out.uses.length, out.skeleton.length)
  if (!out.released) return
  for (const sandbox of [false, true]) {
    const file = writeFinal(`smoke-${sandbox}`, out.final, { sandbox })
    const tokens = out.uses.map((u) => [u.token, PNG.toString('base64')])
    const expected = expectedProbeTree(out.tree, tokens, { sandbox })
    await inChrome([file], (r) => {
      console.log(sandbox, activity(r), treesAgree(r, expected))
      if (!treesAgree(r, expected)) { writeFileSync('/private/tmp/claude-501/e8/got.json', JSON.stringify(r.tree, null, 1)); writeFileSync('/private/tmp/claude-501/e8/want.json', JSON.stringify(expected, null, 1)) }
    })
  }
})
