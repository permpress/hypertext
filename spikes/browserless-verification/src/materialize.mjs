// Turns an accepted skeleton into the file a browser is given: bytes inserted, policy removed. Also
// gives the tree the checker read, with the same two changes, which the loaded page must equal.
import { readFileSync, writeFileSync } from 'node:fs'
import { CSP_META } from './form.mjs'
import { writeFinal } from './insertion.mjs'

export const plain = (n) => (typeof n === 'string' ? n : { n: n.n, a: n.a, c: n.c.map(plain) })

export async function materialize(skeleton, manifest, resources, tree, path) {
  await writeFinal(skeleton, manifest, resources, path)
  const final = readFileSync(path)
  writeFileSync(path, Buffer.from(final.toString('latin1').replace(CSP_META, ''), 'latin1'))
  let text = JSON.stringify(plain(tree))
  for (const [i, slot] of manifest.slots.entries())
    text = text.replace(`PM-${manifest.nonce}-${i}`, readFileSync(resources[slot.resource].path).toString('base64'))
  const expected = JSON.parse(text)
  expected.c[0].c = expected.c[0].c.filter((n) => !(n.n === 'meta' && n.a[0]?.[0] === 'http-equiv'))
  return expected
}
