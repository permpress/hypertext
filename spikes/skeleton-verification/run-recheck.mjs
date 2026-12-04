// Rechecks the fuzz files whose loaded tree differed: the mutation had put whitespace into the
// policy meta, so the exact-text strip left the policy on. Strip it with a tolerant pattern and reload.
import { readFileSync, writeFileSync } from 'node:fs'
import { activity } from './src/oracle.mjs'
import { RUNNERS } from './src/browsers.mjs'
const ids = ['x1015559-false', 'x1015559-true', 'x1025685-false', 'x1025685-true']
const files = []
for (const id of ids) {
  const src = `/private/tmp/claude-501/e8/files/${id}.html`
  const text = readFileSync(src, 'utf8').replace(/<meta[\s/]*http-equiv="Content-Security-Policy"[^>]*>/g, '')
  const out = `/private/tmp/claude-501/e8/files/re-${id}.html`
  writeFileSync(out, text)
  files.push(out)
}
for (const engine of ['chrome', 'firefox', 'webkit'])
  await RUNNERS[engine](files, (result, file) => console.log(engine, file.split('/').pop(), 'policy left:', /Content-Security-Policy/.test(JSON.stringify(result.tree)), 'activity:', activity(result)))
