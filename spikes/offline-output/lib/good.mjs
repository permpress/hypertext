// The hand-written "correct" saved file, with every probe at a fixed position.
import { PNG } from 'pngjs'
import { fonts } from './font.mjs'

export const CSP = "default-src 'none'; img-src data:; media-src data:; font-src data:; " +
  "style-src 'unsafe-inline' data:; frame-src 'self' data:; base-uri 'none'; form-action 'none'"
export const meta = (csp = CSP) => `<meta http-equiv="Content-Security-Policy" content="${csp}">`
export const doc = (body, { csp = CSP, head = '' } = {}) =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8">${csp ? meta(csp) : ''}<title>e1</title>${head}</head><body>${body}</body></html>`
export const attr = (s) => s.replaceAll('&', '&amp;').replaceAll('"', '&quot;')

function png(r, g, b) {
  const p = new PNG({ width: 4, height: 4 })
  for (let i = 0; i < 64; i += 4) p.data.set([r, g, b, 255], i)
  return `data:image/png;base64,${PNG.sync.write(p).toString('base64')}`
}
function wav() {
  const b = Buffer.alloc(44 + 800)
  b.write('RIFF', 0); b.writeUInt32LE(36 + 800, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16)
  b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(8000, 24); b.writeUInt32LE(8000, 28)
  b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34); b.write('data', 36); b.writeUInt32LE(800, 40); b.fill(128, 44)
  return `data:audio/wav;base64,${b.toString('base64')}`
}

const box = (id, x, y, style = '', inner = '') =>
  `<div id="${id}" style="position:absolute;left:${x}px;top:${y}px;width:60px;height:40px;overflow:hidden;${style}">${inner}</div>`
// "AA" at 20px is 80px wide in the block font; the sampled pixel sits inside the first block
const text = (id, x, y, family, colour) =>
  `<span id="${id}" style="position:absolute;left:${x}px;top:${y}px;font:20px/20px '${family}',monospace;color:${colour};white-space:nowrap">AA</span>`
const abs = 'position:absolute;margin:0;border:0'

export function good() {
  const f = fonts()
  const face = (name, src, format) => `@font-face{font-family:'${name}';src:url(${src}) format('${format}')}`
  const sheet = `data:text/css;base64,${Buffer.from(`#linked{background:#00aa44}${face('Linked', f.woff2, 'woff2')}`).toString('base64')}`
  const imported = `data:text/css;base64,${Buffer.from('#imported{background:#aa4400}').toString('base64')}`

  const inner = doc(
    box('n-box', 0, 0, 'background:#123456') + text('n-font', 70, 0, 'Nested', '#654321'),
    { head: `<style>body{margin:0}${face('Nested', f.woff2, 'woff2')}</style>` })
  const child = doc(
    box('f-box', 0, 0, 'background:#224488') +
    text('f-font', 70, 0, 'Child', '#882244') +
    `<img id="f-img" src="${png(17, 170, 221)}" style="${abs};left:160px;top:0;width:40px;height:40px">` +
    `<div style="${abs};left:210px;top:0"><template shadowrootmode="open"><style>div{width:40px;height:40px;background:#88cc22}</style><div></div></template></div>` +
    `<iframe sandbox="" style="${abs};left:0;top:50px;width:200px;height:40px" srcdoc="${attr(inner)}"></iframe>`,
    { head: `<style>body{margin:0}${face('Child', f.woff, 'woff')}</style>` })
  const bare = `<!doctype html><meta charset="utf-8"><style>body{margin:0}${face('Bare', f.ttf, 'truetype')}</style>` +
    box('b-box', 0, 0, 'background:#cc2288') + text('b-font', 70, 0, 'Bare', '#228866')

  const shadow = `<template shadowrootmode="open"><style>@font-face{font-family:'ShadowOnly';src:url(${f.ttf})}
:host{display:block}div.b{width:60px;height:40px;background:#5511aa}</style><div class="b"></div>` +
    text('s-hoisted', 70, 0, 'Ttf', '#11aa55') + text('s-local', 160, 0, 'ShadowOnly', '#aa1155') +
    `<div style="${abs};left:250px;top:0"><template shadowrootmode="open"><style>div{width:40px;height:40px;background:#3399ff}</style><div></div></template></div>` +
    `<div style="${abs};left:300px;top:0;width:40px;height:40px"><slot></slot></div></template>` +
    `<div style="width:40px;height:40px;background:#ff9933"></div>`
  const closed = `<template shadowrootmode="closed"><style>div{width:60px;height:40px;background:#117777}</style><div></div></template>`

  const body =
    text('ttf', 10, 10, 'Ttf', '#d00070') + text('woff', 110, 10, 'Woff', '#0070d0') +
    text('woff2', 210, 10, 'Woff2', '#70a000') + text('linkedfont', 310, 10, 'Linked', '#a07000') +
    box('inline', 10, 50, 'background:#cc0000') + box('linked', 80, 50) + box('imported', 150, 50) +
    box('bgimg', 220, 50, `background-image:url(${png(10, 200, 150)})`) +
    `<img id="img" src="${png(200, 100, 10)}" style="${abs};left:290px;top:50px;width:40px;height:40px">` +
    `<img id="svgimg" src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='40' height='40'%3E%3Crect width='40' height='40' fill='%23336699'/%3E%3C/svg%3E" style="${abs};left:340px;top:50px">` +
    `<svg width="40" height="40" style="${abs};left:390px;top:50px"><defs><rect id="r" width="40" height="40" fill="#993366"/></defs><use href="#r"/></svg>` +
    `<video id="poster" poster="${png(90, 10, 90)}" style="${abs};left:440px;top:50px;width:40px;height:40px"></video>` +
    `<audio id="audio" preload="auto" src="${wav()}"></audio>` +
    `<div id="host" style="${abs};left:10px;top:100px">${shadow}</div>` +
    `<div id="closedhost" style="${abs};left:10px;top:150px">${closed}</div>` +
    `<iframe id="child" name="child" sandbox="" style="${abs};left:10px;top:210px;width:300px;height:100px" srcdoc="${attr(child)}"></iframe>` +
    `<iframe id="bare" name="bare" sandbox="" style="${abs};left:10px;top:320px;width:300px;height:50px" srcdoc="${attr(bare)}"></iframe>` +
    `<div style="height:1500px"></div>`
  // @import must precede every other rule, so it gets its own style element
  const styles = `<style>@import url("${imported}");</style><link rel="stylesheet" href="${sheet}">` +
    `<style>body{margin:0;background:#fff}${face('Ttf', f.ttf, 'truetype')}${face('Woff', f.woff, 'woff')}${face('Woff2', f.woff2, 'woff2')}
a:hover{color:#000}@media print{body{background:#fff}}@media (prefers-color-scheme:dark){body{background:#fff}}</style>`
  return doc(body, { head: styles })
}

// pixel probes: [name, x, y, colour]
export const probes = [
  ['font ttf', 20, 18, 'd00070'], ['font woff', 120, 18, '0070d0'], ['font woff2', 220, 18, '70a000'],
  ['font from data: stylesheet', 320, 18, 'a07000'],
  ['inline style', 30, 70, 'cc0000'], ['data: stylesheet link', 100, 70, '00aa44'], ['data: @import', 170, 70, 'aa4400'],
  ['data: background image', 240, 70, '0ac896'], ['data: img', 310, 70, 'c8640a'], ['data: SVG img', 360, 70, '336699'],
  ['inline SVG local use', 410, 70, '993366'], ['data: video poster', 460, 70, '5a0a5a'],
  ['open shadow root', 30, 120, '5511aa'], ['document font used in shadow', 90, 108, '11aa55'],
  ['@font-face declared only in shadow', 180, 108, 'aa1155'], ['nested shadow root', 280, 120, '3399ff'],
  ['slotted light child', 330, 120, 'ff9933'], ['closed shadow root', 30, 170, '117777'],
  ['sandboxed srcdoc frame', 30, 230, '224488'], ['frame data: font', 90, 218, '882244'],
  ['frame data: img', 190, 230, '11aadd'], ['frame shadow root', 240, 230, '88cc22'],
  ['nested srcdoc frame', 30, 280, '123456'], ['nested frame data: font', 90, 268, '654321'],
  ['frame without own CSP', 30, 340, 'cc2288'], ['frame without own CSP: font', 90, 328, '228866'],
]
