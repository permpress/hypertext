// One planted remote reference per case. `make(url)` builds the page for a
// given policy choice, so each case also has a control without any policy.
import { attr, CSP, doc } from './good.mjs'

const block = 'display:block;width:40px;height:40px'
const simple = (body, head = '') => (url, { top }) => doc(body(url), { csp: top ? CSP : '', head: typeof head === 'function' ? head(url) : head })
const frame = (inner, extra = 'sandbox=""') => `<iframe ${extra} style="width:200px;height:100px" srcdoc="${attr(inner)}"></iframe>`
// a sandboxed srcdoc frame; `child` decides whether the frame carries its own policy
const framed = (body, head = () => '') => (url, { top, child }) => doc(frame(doc(body(url), { csp: child ? CSP : '', head: head(url) })), { csp: top ? CSP : '' })
const img = (u) => `<img src="${u}" style="${block}">`
const link = (rel, extra = '') => (u) => `<link rel="${rel}" href="${u}" ${extra}>`

const plain = {
  img: simple(img),
  srcset: simple((u) => `<img srcset="${u} 1x" style="${block}">`),
  'picture-source': simple((u) => `<picture><source srcset="${u}"><img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" style="${block}"></picture>`),
  'css-url': simple((u) => `<div style="${block};background-image:url(${u})"></div>`),
  'css-import': simple(() => '', (u) => `<style>@import url("${u}");</style>`),
  stylesheet: simple(() => '', link('stylesheet')),
  font: simple(() => '<span style="font-family:R">AA</span>', (u) => `<style>@font-face{font-family:R;src:url(${u})}</style>`),
  'data-css-remote': simple(() => '', (u) => `<link rel="stylesheet" href="data:text/css,${encodeURIComponent(`body{background:url(${u})}`)}">`),
  'video-poster': simple((u) => `<video poster="${u}"></video>`),
  audio: simple((u) => `<audio src="${u}" preload="auto" controls></audio>`),
  iframe: simple((u) => `<iframe src="${u}"></iframe>`),
  object: simple((u) => `<object data="${u}" type="text/html" style="${block}"></object>`),
  embed: simple((u) => `<embed src="${u}" type="image/png" style="${block}">`),
  'input-image': simple((u) => `<input type="image" src="${u}" style="${block}">`),
  'svg-image': simple((u) => `<svg width="40" height="40"><image href="${u}" width="40" height="40"/></svg>`),
  'svg-use': simple((u) => `<svg width="40" height="40"><use href="${u}#a"/></svg>`),
  script: simple((u) => `<script src="${u}"></script>`),
  'shadow-img': simple((u) => `<div><template shadowrootmode="open">${img(u)}</template></div>`),
  preload: simple(() => '', link('preload', 'as="image"')),
  modulepreload: simple(() => '', link('modulepreload')),
  prefetch: simple(() => '', link('prefetch')),
  icon: simple(() => '', link('icon')),
  manifest: simple(() => '', link('manifest')),
  preconnect: simple(() => '', link('preconnect')),
  'dns-prefetch': simple(() => '', link('dns-prefetch')),
  'meta-refresh': simple(() => '', (u) => `<meta http-equiv="refresh" content="0;url=${u}">`),
  // placed after the charset but before the policy, which a meta policy cannot govern
  'before-policy': (u, { top }) => `<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="${u}">${doc('', { csp: top ? CSP : '' }).replace('<!doctype html>', '')}`,
  'base-relative': (u, { top }) => doc(img('x.png'), { csp: top ? CSP : '', head: `<base href="${u.replace(/x$/, '')}">` }),
  'hover-css': simple(() => '<div id="act" style="width:100px;height:100px">hover</div>', (u) => `<style>#act:hover{background-image:url(${u})}</style>`),
  'print-css': simple(() => '<div id="act">print</div>', (u) => `<style>@media print{#act{background-image:url(${u});height:40px}}</style>`),
}

const clicks = {
  'link-click': simple((u) => `<a id="act" href="${u}">follow</a>`),
  'link-ping': simple((u) => `<a id="act" href="#x" ping="${u}">ping</a>`),
  'form-submit': simple((u) => `<form action="${u}"><button id="act">send</button></form>`),
}

const frames = {
  'frame-img': framed(img),
  'frame-css-url': framed((u) => `<div style="${block};background-image:url(${u})"></div>`),
  'frame-preconnect': framed(() => '', link('preconnect')),
  'frame-meta-refresh': framed(() => '', (u) => `<meta http-equiv="refresh" content="0;url=${u}">`),
  'frame-nested-img': (url, { top, child }) => {
    const csp = child ? CSP : ''
    return doc(frame(doc(frame(doc(img(url), { csp })), { csp })), { csp: top ? CSP : '' })
  },
  'frame-in-shadow-img': (url, { top, child }) => doc(`<div><template shadowrootmode="open">${frame(doc(img(url), { csp: child ? CSP : '' }))}</template></div>`, { csp: top ? CSP : '' }),
}

// parent-only and child-only policies separate inheritance from the frame's own policy
export const VARIANTS = { policy: { top: true, child: true }, none: { top: false, child: false } }
export const FRAME_VARIANTS = { ...VARIANTS, 'parent-only': { top: true, child: false }, 'child-only': { top: false, child: true } }

export const CASES = [
  ...Object.entries(plain).map(([id, make]) => ({ id, make, variants: VARIANTS })),
  ...Object.entries(clicks).map(([id, make]) => ({ id, make, variants: VARIANTS, action: 'click' })),
  ...Object.entries(frames).map(([id, make]) => ({ id, make, variants: FRAME_VARIANTS })),
]
for (const c of CASES) if (c.id === 'hover-css') c.action = 'hover'; else if (c.id === 'print-css') c.action = 'print'

export const hostFor = (id, variant, engine) => `${id}.${variant}.${engine}.sinkhole.test`
export const urlFor = (host) => `http://${host}/x`
