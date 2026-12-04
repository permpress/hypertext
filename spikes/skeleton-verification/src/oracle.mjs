// Turns released bytes into files without the page's policy (and optionally without sandbox=""),
// loads them in browsers, and judges: no request, no script, no console, no dialog, no connection,
// and a loaded tree equal to the intended tree with the tokens replaced.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { escapeAttribute, POLICY_META } from './serialize.mjs'

export const OUT = process.env.E8_OUT ?? '/private/tmp/claude-501/e8/files'
mkdirSync(OUT, { recursive: true })

const escapedVariants = (text, levels = 10) => {
  const out = []
  let current = text
  for (let i = 0; i < levels; i++) {
    out.push(current)
    current = escapeAttribute(current)
  }
  return out
}
const POLICY_VARIANTS = escapedVariants(POLICY_META)
const SANDBOX_VARIANTS = escapedVariants(' sandbox=""')

/** The file text with the policy (and sandbox) removed at every nesting level. */
export function stripText(text, { sandbox }) {
  let out = text
  for (const v of POLICY_VARIANTS) out = out.replaceAll(v, '')
  if (sandbox) for (const v of SANDBOX_VARIANTS) out = out.replaceAll(v, '')
  return out
}

const stripAttributeValue = (value, options) => stripText(value, options)

/** The intended tree after the same stripping and after tokens became base64. */
export function expectedProbeTree(tree, tokens, options) {
  const substitute = (s) => {
    let out = s
    for (const [token, base64] of tokens) out = out.replaceAll(token, base64)
    return out
  }
  const kids = (list) => {
    const out = []
    for (const k of list) {
      if (typeof k === 'string') {
        if (typeof out[out.length - 1] === 'string') out[out.length - 1] += substitute(k)
        else out.push(substitute(k))
      } else out.push(element(k))
    }
    return out
  }
  const element = (el) => {
    let attributes = el.attributes.map(([n, v]) => [n, substitute(typeof v === 'string' && el.name === 'iframe' && n === 'srcdoc' ? stripAttributeValue(v, options) : v)])
    if (options.sandbox && el.name === 'iframe') attributes = attributes.filter(([n]) => n !== 'sandbox')
    let children = el.children.filter((k) => !(typeof k === 'object' && k.name === 'template' && k.content && el.name !== 'template'))
    const out = { n: el.name, a: attributes, c: [] }
    const shadow = el.children.find((k) => typeof k === 'object' && k.name === 'template' && k.content)
    if (shadow) out.s = kids(shadow.content)
    if (el.name === 'head') children = children.filter((k) => !(typeof k === 'object' && k.attributes.some(([n, v]) => n === 'http-equiv' && v === 'Content-Security-Policy')))
    out.c = kids(children)
    if (options.sandbox && el.srcdoc) out.f = { mode: 'CSS1Compat', c: element(el.srcdoc.root) }
    return out
  }
  return element(tree.root)
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

export function writeFinal(name, bytes, options = { sandbox: false, policy: true }) {
  const text = Buffer.isBuffer(bytes) ? bytes.toString('utf8') : bytes
  const stripped = stripText(text, options)
  const file = join(OUT, `${name}.html`)
  writeFileSync(file, stripped)
  return file
}

/** What went wrong when a loaded file did anything at all. */
export function activity(result) {
  const bad = []
  if (result.error) bad.push(`error ${result.error}`)
  if (result.requests?.length) bad.push(`requests ${result.requests.join('; ')}`)
  if (result.scripts?.length) bad.push(`scripts ${result.scripts.join('; ')}`)
  // Decoder complaints about media bytes and the probe's own access to sandboxed frames are not page activity.
  const consoleActivity = (result.console ?? []).filter((m) => !/Media resource|All candidate resources|Blocked a frame at|Sandbox access violation|sandboxed and lacks/.test(m))
  if (consoleActivity.length) bad.push(`console ${consoleActivity.join('; ')}`)
  if (result.dialogs?.length) bad.push(`dialogs ${result.dialogs.join('; ')}`)
  if (result.connections) bad.push(`connections ${result.connections}`)
  return bad
}

export function treesAgree(result, expected) {
  return same(result.tree, expected)
}
