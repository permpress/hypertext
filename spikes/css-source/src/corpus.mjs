// The corpus: each case is a page at http://a.test/p/<id>.html plus the files it loads.
// Image files differ by path on purpose: /css/img/red.svg is red, /p/img/red.svg is purple, so a
// relative address read against the wrong base paints a different colour instead of nothing.
export const A = 'http://a.test'
export const B = 'http://b.test'
const svg = (fill) => `<svg xmlns="http://www.w3.org/2000/svg" width="40" height="30"><rect width="40" height="30" fill="${fill}"/></svg>`
const T = '.t{display:inline-block;width:50px;height:30px;margin:3px;border:1px solid #888}'
const boxes = (n) => Array.from({ length: n }, (_, i) => `<div class="t t${i + 1}"></div>`).join('')
const page = (head, body = boxes(4), script = '') =>
  `<!doctype html><html><head><meta charset="utf-8"><title>c</title>${head}</head><body style="margin:8px;font:12px sans-serif">${body}${script ? `<script>${script}</script>` : ''}</body></html>`
const css = (body, headers = {}) => ({ type: 'text/css', body, headers })
const link = (href, extra = '') => `<link rel="stylesheet" href="${href}"${extra}>`
const style = (t, attrs = '') => `<style${attrs}>${t}</style>`

export const SHARED = {
  '/img/red.svg': { type: 'image/svg+xml', body: svg('#d22') },
  '/img/green.svg': { type: 'image/svg+xml', body: svg('#2a2') },
  '/img/blue.svg': { type: 'image/svg+xml', body: svg('#22d') },
  '/css/img/red.svg': { type: 'image/svg+xml', body: svg('#d22') },
  '/css/sub/img/red.svg': { type: 'image/svg+xml', body: svg('#d80') },
  '/p/img/red.svg': { type: 'image/svg+xml', body: svg('#a3c') },
  '/css/img/green.svg': { type: 'image/svg+xml', body: svg('#2a2') },
}
const dataBlue = `url("data:image/svg+xml;utf8,%3Csvg xmlns='http://www.w3.org/2000/svg' width='40' height='30'%3E%3Crect width='40' height='30' fill='%2322d'/%3E%3C/svg%3E")`
const BASIC = `${T}.t1{background:#e33}.t2{background:rgb(31 78 160)}.t3{background:hsl(120 50% 40%)}.t4{background:#fa0;border:2px solid #000}`

/** @type {{id:string, group:string, html:string, files?:Record<string,any>, bfiles?:Record<string,any>, note?:string}[]} */
export const CASES = [
  { id: 'inline', group: 'basic', html: page(style(BASIC)) },
  { id: 'linked', group: 'basic', html: page(link('/css/a.css')), files: { '/css/a.css': css(BASIC) } },
  { id: 'linked-rel-url', group: 'url', html: page(link('/css/rel.css')), files: { '/css/rel.css': css(`${T}.t1{background:url(img/red.svg)}.t2{background:url('img/green.svg')}`) } },
  { id: 'linked-abs-url', group: 'url', html: page(link('/css/abs.css')), files: { '/css/abs.css': css(`${T}.t1{background:url(http://a.test/img/green.svg)}`) } },
  { id: 'linked-data-url', group: 'url', html: page(link('/css/data.css')), files: { '/css/data.css': css(`${T}.t1{background:${dataBlue}}`) } },
  { id: 'inline-rel-url', group: 'url', html: page(style(`${T}.t1{background:url(img/red.svg)}`)) },
  { id: 'base-href', group: 'url', html: page(`<base href="http://a.test/css/">${style(`${T}.t1{background:url(img/red.svg)}`)}${link('x.css')}`), files: { '/css/x.css': css('.t2{background:url(img/green.svg)}') } },
  { id: 'url-forms', group: 'url', html: page(link('/css/forms.css')), files: { '/css/forms.css': css(`${T}.t1{background:url( "img/red.svg" )}.t2{border:6px solid;border-image:url(img/green.svg) 10 stretch}.t3{cursor:url(img/red.svg),auto;background:#0aa}.t4{list-style-image:url(img/red.svg);background:#a0a}`) } },
  { id: 'image-set', group: 'url', html: page(link('/css/is.css')), files: { '/css/is.css': css(`${T}.t1{background-image:image-set(url(img/red.svg) 1x,url(img/green.svg) 2x)}.t2{background-image:-webkit-image-set(url(img/green.svg) 1x)}`) } },
  { id: 'custom-prop-url', group: 'url', html: page(`${link('/css/cp.css')}${style(':root{--pg:url(img/red.svg)}.t2{background:var(--pg)}')}`), files: { '/css/cp.css': css(`${T}:root{--bg:url(img/red.svg)}.t1{background:var(--bg)}`) } },
  { id: 'font-face', group: 'url', html: page(link('/css/ff.css')), files: { '/css/ff.css': css(`${T}@font-face{font-family:F1;src:url(fonts/f.woff2) format("woff2")}.t1{font-family:F1;background:#e33}`) } },
  { id: 'import-chain', group: 'import', html: page(link('/css/ic-a.css')), files: { '/css/ic-a.css': css(`@import url(ic-b.css);${T}.t1{background:#e33}`), '/css/ic-b.css': css(`@import "ic-c.css";.t2{background:#33e}`), '/css/ic-c.css': css('.t3{background:#3e3}') } },
  { id: 'import-media', group: 'import', html: page(link('/css/im.css')), files: { '/css/im.css': css(`@import url(im-1.css) screen and (min-width:100px);@import url(im-2.css) print;${T}`), '/css/im-1.css': css('.t1{background:#e33}'), '/css/im-2.css': css('.t2{background:#e33}') } },
  { id: 'import-layer', group: 'import', html: page(link('/css/il.css')), files: { '/css/il.css': css(`@import url(il-1.css) layer(base);${T}.t1{background:green !important}`), '/css/il-1.css': css('.t1{background:blue !important}') } },
  { id: 'import-supports', group: 'import', html: page(link('/css/isu.css')), files: { '/css/isu.css': css(`@import url(isu-1.css) supports(display:grid);@import url(isu-2.css) supports(foo:bar);${T}`), '/css/isu-1.css': css('.t1{background:#e33}'), '/css/isu-2.css': css('.t2{background:#e33}') } },
  { id: 'import-rel-url', group: 'import', html: page(link('/css/iru.css')), files: { '/css/iru.css': css(`@import url(sub/iru-1.css);${T}`), '/css/sub/iru-1.css': css('.t1{background:url(img/red.svg)}') } },
  { id: 'import-in-style', group: 'import', html: page(style(`@import url(/css/ist-1.css);${T}`)), files: { '/css/ist-1.css': css('.t1{background:#e33}') } },
  { id: 'import-late-ignored', group: 'dropped', html: page(link('/css/ila.css')), files: { '/css/ila.css': css(`${T}.t1{background:#e33}@import url(ila-1.css);`), '/css/ila-1.css': css('.t2{background:#e33}') } },
  { id: 'layer-block', group: 'modern', html: page(style(`${T}@layer a,b;@layer b{.t1{background:blue}}@layer a{.t1{background:red}}`)) },
  { id: 'supports-block', group: 'modern', html: page(style(`${T}@supports (display:grid){.t1{background:#e33}}@supports (foo:bar){.t2{background:#e33}}@supports not (foo:bar){.t3{background:#33e}}`)) },
  { id: 'container', group: 'modern', html: page(style(`${T}.w{container-type:inline-size;width:300px}@container (min-width:200px){.t1{background:#e33}}@container (min-width:900px){.t2{background:#e33}}`), `<div class="w"><div class="t t1"></div><div class="t t2"></div></div>`) },
  { id: 'nesting', group: 'modern', html: page(style(`${T}.p{background:#eee;padding:4px;.t1{background:#e33}&:hover{background:#000}@media (min-width:100px){.t2{background:#33e}}}`), `<div class="p"><div class="t t1"></div><div class="t t2"></div></div>`) },
  { id: 'is-where-has', group: 'modern', html: page(style(`${T}:is(.t1,.t2){background:#e33}:where(.t3){background:#33e}.t4:has(+ .t9){background:#000}.p:has(.t1){outline:3px solid #0a0}`), `<div class="p">${boxes(4)}</div>`) },
  { id: 'scope-starting', group: 'modern', html: page(style(`${T}@scope (.p){.t1{background:#e33}}@starting-style{.t2{background:#33e}}.t3{@starting-style{background:#33e}}`), `<div class="p">${boxes(3)}</div>`) },
  { id: 'vendor-prefix', group: 'dropped', html: page(style(`${T}.t1{-webkit-box-shadow:0 0 0 5px #e33;-webkit-appearance:none;-moz-appearance:none;-webkit-text-size-adjust:100%}.t2{-webkit-transform:rotate(5deg);-webkit-background-clip:padding-box;background:#33e}.t3{-moz-osx-font-smoothing:grayscale;-webkit-user-select:none;-ms-filter:x;background:#3e3}`)) },
  { id: 'dropped-at-parse', group: 'dropped', html: page(style(`${T}.t1{background:#e33;color:}.t2{bogus-prop:1;background:#33e}.t3:foo(){background:#000}@bogus x{.t3{background:#000}}.t4{background:#3e3;width:calc(1px +)}@media screen and (min-width:1px){.t4{height:50px}}`)) },
  { id: 'syntax-zoo', group: 'syntax', html: page(style(`@charset "utf-8";/* c1 */${T}.t1{background:#e33!important;/* inner */}.t2{background:color-mix(in srgb,red 40%,blue)}@keyframes k{from{opacity:.5}to{opacity:1}}@property --x{syntax:'<length>';inherits:false;initial-value:0px}@page{margin:1cm}.t3{background:#33e;margin:0 auto 0 3px;font:12px/1.2 serif}.t4{background:url(  img/red.svg  ) no-repeat center / cover,#aaa}`)) },
  { id: 'selectors-strings', group: 'syntax', html: page(style(`${T}.t1[data-x="a}b"]{background:#e33}.\\31 23{background:#33e}.t3::after{content:"}{;";color:#000}[lang|=en],.t4{background:#3e3}`), `<div class="t t1" data-x="a}b"></div><div class="t 123"></div><div class="t t3"></div><div class="t t4"></div>`) },
  { id: 'unicode', group: 'syntax', html: page(link('/css/u.css')), files: { '/css/u.css': css(`@charset "utf-8";${T}.t1::before{content:"é漢🙂";color:#e33}.t2{background:#33e}`) } },
  { id: 'order-three-sheets', group: 'basic', html: page(`${link('/css/o1.css')}${style('.t1{background:#33e}')}${link('/css/o2.css')}`), files: { '/css/o1.css': css(`${T}.t1{background:#e33}.t2{background:#e33}`), '/css/o2.css': css('.t2{background:#3e3}') } },
  { id: 'media-print-style', group: 'media', html: page(`${style(T)}${style('.t1{background:#e33}', ' media="print"')}${style('.t2{background:#33e}', ' media="screen and (min-width:100px)"')}${link('/css/mq.css', ' media="(max-width:10px)"')}`), files: { '/css/mq.css': css('.t3{background:#e33}') } },
  { id: 'disabled-alternate', group: 'media', html: page(`${style(T)}${link('/css/d1.css')}${link('/css/d2.css', ' disabled')}<link rel="alternate stylesheet" title="alt" href="/css/d3.css">`, boxes(4), `document.querySelector('link[href="/css/d1.css"]').sheet.disabled = true`), files: { '/css/d1.css': css('.t1{background:#e33}'), '/css/d2.css': css('.t2{background:#e33}'), '/css/d3.css': css('.t3{background:#e33}') } },
  { id: 'insert-rule-style', group: 'cssom', html: page(style(T), boxes(4), `document.styleSheets[0].insertRule('.t1{background:#e33}', 1); document.styleSheets[0].insertRule('.t2{background:url(img/red.svg)}')`) },
  { id: 'insert-rule-linked', group: 'cssom', html: page(link('/css/ir.css'), boxes(4), `document.styleSheets[0].insertRule('.t1{background:#e33}', 1)`), files: { '/css/ir.css': css(T) } },
  { id: 'delete-rule', group: 'cssom', html: page(style(`${T}.t1{background:#e33}.t2{background:#33e}`), boxes(4), `document.styleSheets[0].deleteRule(1)`) },
  { id: 'text-content-changed', group: 'cssom', html: page(style(`${T}.t1{background:#e33}`), boxes(4), `document.querySelector('style').textContent = '${T}.t2{background:#33e}'`) },
  { id: 'cssom-mutation', group: 'cssom', html: page(style(`${T}.t1{background:#e33}.t2{background:#33e}.t3{background:#3e3;width:50px}`), boxes(4), `const r = document.styleSheets[0].cssRules; r[1].style.setProperty('background','#0aa'); r[2].selectorText = '.t4'; r[3].style.removeProperty('width'); r[3].style.setProperty('height','10px')`) },
  { id: 'adopted-document', group: 'cssom', html: page(style(T), boxes(4), `const s = new CSSStyleSheet(); s.replaceSync('.t1{background:#e33}.t2{background:url(img/red.svg)}'); s.insertRule('.t3{background:#33e}'); document.adoptedStyleSheets = [s]`) },
  { id: 'adopted-shadow', group: 'shadow', html: page(style(T), '<div id="h"></div>', `const sr = document.getElementById('h').attachShadow({mode:'open'}); sr.innerHTML = '<div class="t t1"></div><div class="t t2"></div>'; const s = new CSSStyleSheet(); s.replaceSync('.t{display:inline-block;width:50px;height:30px;margin:3px}.t1{background:#e33}:host{display:block;background:#eee}'); sr.adoptedStyleSheets = [s]`) },
  { id: 'shadow-style', group: 'shadow', html: page(style('.t1{background:#aaa}'), '<div id="h"></div><div class="t t1"></div>', `const sr = document.getElementById('h').attachShadow({mode:'open'}); sr.innerHTML = '<style>.t{display:inline-block;width:50px;height:30px;margin:3px}.t1{background:#e33}::slotted(b){color:red}:host{display:block;background:#eee}</style><div class="t t1"></div><div class="t t2"></div>'`) },
  { id: 'shadow-link', group: 'shadow', html: page(style(T), '<div id="h"></div>', `const sr = document.getElementById('h').attachShadow({mode:'open'}); sr.innerHTML = '<link rel="stylesheet" href="/css/sl.css"><div class="t t1"></div>'`), files: { '/css/sl.css': css('.t{display:inline-block;width:50px;height:30px;margin:3px}.t1{background:url(img/red.svg)}') } },
  { id: 'frame-srcdoc', group: 'frame', html: page(style(T), '<iframe id="f" width="300" height="80" srcdoc="&lt;style&gt;.t{display:inline-block;width:50px;height:30px;margin:3px}.t1{background:#e33}&lt;/style&gt;&lt;div class=&quot;t t1&quot;&gt;&lt;/div&gt;"></iframe>') },
  { id: 'frame-src-linked', group: 'frame', html: page(style(T), '<iframe width="300" height="80" src="/p/frame-inner.html"></iframe>'), files: { '/p/frame-inner.html': { type: 'text/html', body: page(link('/css/fr.css'), boxes(2)) }, '/css/fr.css': css('.t{display:inline-block;width:50px;height:30px;margin:3px}.t1{background:url(img/red.svg)}.t2{background:#33e}') } },
  { id: 'frame-cross-origin', group: 'frame', html: page(style(T), '<iframe width="300" height="80" src="http://b.test/frame.html"></iframe>'), bfiles: { '/frame.html': { type: 'text/html', body: page(link('/fx.css'), boxes(2)) }, '/fx.css': css('.t{display:inline-block;width:50px;height:30px;margin:3px}.t1{background:#e33}') } },
  { id: 'xo-no-cors', group: 'cross-origin', html: page(`${style('.t1{background:#aaa}')}${link('http://b.test/xo1.css')}`), bfiles: { '/xo1.css': css(`${T}.t1{background:#e33}.t2{background:url(i/red.svg)}`) }, },
  { id: 'xo-cors', group: 'cross-origin', html: page(`${link('http://b.test/xo2.css', ' crossorigin="anonymous"')}`), bfiles: { '/xo2.css': css(`${T}.t1{background:#e33}.t2{background:url(i/red.svg)}`, { 'access-control-allow-origin': '*' }), '/i/red.svg': { type: 'image/svg+xml', body: svg('#d22') } } },
  { id: 'xo-acao-no-attribute', group: 'cross-origin', html: page(link('http://b.test/xo3.css')), bfiles: { '/xo3.css': css(`${T}.t1{background:#e33}`, { 'access-control-allow-origin': '*' }) } },
  { id: 'xo-attribute-no-acao', group: 'cross-origin', html: page(`${style(T)}${link('http://b.test/xo4.css', ' crossorigin="anonymous"')}`), bfiles: { '/xo4.css': css('.t1{background:#e33}') } },
  { id: 'xo-import-from-local', group: 'cross-origin', html: page(link('/css/xi.css')), files: { '/css/xi.css': css(`@import url(http://b.test/xi-1.css);${T}.t2{background:#33e}`) }, bfiles: { '/xi-1.css': css('.t1{background:#e33}') } },
  { id: 'xo-cors-import', group: 'cross-origin', html: page(link('/css/xc.css', '')), files: { '/css/xc.css': css(`@import url(http://b.test/xc-1.css);${T}`) }, bfiles: { '/xc-1.css': css('.t1{background:#e33}', { 'access-control-allow-origin': '*' }) } },
]
