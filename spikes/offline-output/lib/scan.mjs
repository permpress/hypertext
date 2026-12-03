// Static scan: every reference that is not data:, a fragment or about:blank.
// It descends into srcdoc, declarative shadow templates, CSS and data: documents.
import { tokenize, tokenTypes as T } from 'css-tree'
import { parse } from 'parse5'

const local = (u) => /^(data:|#|about:blank$|about:srcdoc$)/i.test(u) || u === ''
const HINTS = /^(preconnect|dns-prefetch)$/i

export function scanHtml(html, where = 'document', out = []) {
  const walk = (n) => {
    const tag = n.tagName
    const a = Object.fromEntries((n.attrs ?? []).map((x) => [x.prefix ? `${x.prefix}:${x.name}` : x.name, x.value]))
    const add = (raw, how) => ref(raw, `${where} ${how}`, out)
    if (tag) {
      for (const k of ['src', 'poster', 'background', 'action', 'formaction']) if (k in a) add(a[k], `${tag}[${k}]`)
      if (tag === 'object' && 'data' in a) add(a.data, 'object[data]')
      if ('ping' in a) for (const u of a.ping.split(/\s+/)) add(u, `${tag}[ping]`)
      if (!['a', 'area'].includes(tag)) for (const k of ['href', 'xlink:href']) if (k in a) add(a[k], `${tag}[${k}]${HINTS.test(a.rel ?? '') ? ` ${a.rel}` : ''}`)
      for (const k of ['srcset', 'imagesrcset']) if (k in a) for (const m of a[k].matchAll(/(?:^|,)\s*(data:\S+|[^\s,]+)(?:\s+[^,]*)?/g)) add(m[1], `${tag}[${k}]`)
      if (tag === 'meta' && /refresh/i.test(a['http-equiv'] ?? '')) { const m = /url\s*=\s*['"]?([^'"]+)/i.exec(a.content ?? ''); if (m) add(m[1], 'meta refresh') }
      if ('style' in a) scanCss(a.style, `${where} ${tag}[style]`, out)
      if ('srcdoc' in a) scanHtml(a.srcdoc, `${where} > srcdoc`, out)
      if (tag === 'style') scanCss((n.childNodes ?? []).map((c) => c.value).join(''), `${where} <style>`, out)
      if (tag === 'script') out.push({ url: '(script element)', where })
    }
    for (const c of n.childNodes ?? []) walk(c)
    if (n.content) walk(n.content)
  }
  // with scripting disabled, as in a sandboxed frame, noscript content is live markup
  walk(parse(html, { scriptingEnabled: false }))
  return out
}

function ref(raw, where, out) {
  const url = raw.trim()
  if (url.startsWith('data:')) {
    const m = /^data:([^,]*),(.*)$/s.exec(url)
    if (!m || !/^(text\/css|text\/html|image\/svg\+xml)/i.test(m[1])) return
    const body = /;base64/i.test(m[1]) ? Buffer.from(m[2], 'base64').toString() : decodeURIComponent(m[2])
    if (/^text\/css/i.test(m[1])) scanCss(body, `${where} > data:css`, out)
    else scanHtml(body, `${where} > data:markup`, out)
  } else if (!local(url)) out.push({ url, where })
}

export function scanCss(css, where, out) {
  const toks = []
  tokenize(css, (type, s, e) => { if (type !== T.WhiteSpace && type !== T.Comment) toks.push([type, css.slice(s, e)]) })
  const str = (v) => v.slice(1, -1)
  const stack = []
  let importing = false
  for (const [type, v] of toks) {
    if (type === T.Url) { ref(v.slice(4, -1).trim(), where, out); importing = false }
    else if (type === T.Function) stack.push(v.toLowerCase())
    else if (type === T.LeftParenthesis) stack.push('(')
    else if (type === T.RightParenthesis) stack.pop()
    else if (type === T.AtKeyword) importing = v.toLowerCase() === '@import'
    else if (type === T.String && (importing || /^(url|(-webkit-)?image-set)\($/.test(stack.at(-1) ?? ''))) { ref(str(v), where, out); importing = false }
  }
}
