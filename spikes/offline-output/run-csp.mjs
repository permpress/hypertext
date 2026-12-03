// Gate 3: what the meta policy does on file: pages, one behaviour per row.
import { writeFileSync } from 'node:fs'
import { PNG } from 'pngjs'
import { ENGINES, sleep, within, withContext, writePage } from './lib/browsers.mjs'
import { fonts } from './lib/font.mjs'
import { attr, CSP, doc } from './lib/good.mjs'
import { sinkhole } from './lib/sinkhole.mjs'

const solid = (hex) => {
  const p = new PNG({ width: 4, height: 4 })
  for (let i = 0; i < 64; i += 4) p.data.set([...Buffer.from(hex, 'hex'), 255], i)
  return PNG.sync.write(p)
}
const dataImg = `data:image/png;base64,${solid('c8640a').toString('base64')}`
const at = 'position:absolute;left:0;top:0;width:60px;height:40px;border:0;margin:0'
const body0 = '<style>body{margin:0}</style>'
const f = fonts()
const fontPage = (opts) => doc(`<span style="font:20px/20px T,monospace;color:#d00070;position:absolute;left:0;top:0">AA</span>`, { ...opts, head: `<style>body{margin:0}@font-face{font-family:T;src:url(${f.woff2})}</style>` })
const imgPage = (opts) => doc(`<img src="${dataImg}" style="${at}">`, { ...opts, head: body0 })
const box = `<div style="${at};background:#224488"></div>`
const framePage = (src, opts) => doc(`<iframe ${src} style="${at}"></iframe>`, { ...opts, head: body0 })
const srcdoc = `sandbox="" srcdoc="${attr(box)}"`
const without = (name) => CSP.split('; ').filter((d) => !d.startsWith(name)).join('; ')

// [name, page, sampled pixel] — the pixel says whether the thing rendered
const renders = [
  ['data: font, proposed policy', fontPage({}), 'd00070'],
  ['data: font, font-src removed', fontPage({ csp: without('font-src') }), 'd00070'],
  ['data: img, proposed policy', imgPage({}), 'c8640a'],
  ['data: img, img-src removed', imgPage({ csp: without('img-src') }), 'c8640a'],
  ['inline style attribute, proposed policy', doc(box, { head: body0 }), '224488'],
  ["inline style attribute, 'unsafe-inline' removed", doc(box, { csp: "default-src 'none'; style-src data:" }), '224488'],
  ['sandboxed srcdoc, proposed policy', framePage(srcdoc, {}), '224488'],
  ['sandboxed srcdoc, frame-src removed', framePage(srcdoc, { csp: without('frame-src') }), '224488'],
  ["sandboxed srcdoc, frame-src 'none'", framePage(srcdoc, { csp: `${without('frame-src')}; frame-src 'none'` }), '224488'],
  ['data: URL frame, proposed policy', framePage(`sandbox="" src="data:text/html,${encodeURIComponent(box)}"`, {}), '224488'],
  ['child policy stricter than parent (img-src none)', framePage(`sandbox="" srcdoc="${attr(imgPage({ csp: "default-src 'none'; style-src 'unsafe-inline'" }))}"`, {}), 'c8640a'],
  ['sibling file: img, proposed policy', doc(`<img src="sibling.png" style="${at}">`, { head: body0 }), 'c8640a'],
  ["sibling file: img, img-src 'none'", doc(`<img src="sibling.png" style="${at}">`, { csp: "default-src 'none'; img-src 'none'; style-src 'unsafe-inline'", head: body0 }), 'c8640a'],
  ['sibling file: img, no policy', doc(`<img src="sibling.png" style="${at}">`, { csp: '', head: body0 }), 'c8640a'],
  ["sibling file: frame, proposed policy (frame-src 'self')", framePage('sandbox="" src="sibling-frame.html"', {}), '224488'],
  ["sibling file: frame, frame-src data: only", framePage('sandbox="" src="sibling-frame.html"', { csp: CSP.replace("frame-src 'self' data:", 'frame-src data:') }), '224488'],
  ['@font-face only inside shadow root, no policy', doc(`<div><template shadowrootmode="open"><style>@font-face{font-family:S;src:url(${f.woff2})}</style><span style="font:20px/20px S,monospace;color:#d00070;position:absolute;left:0;top:0">AA</span></template></div>`, { csp: '', head: body0 }), 'd00070'],
]

// scripts report themselves by fetching from the sinkhole, which also works in frames
const beacon = (host) => `<script>new Image().src='http://${host}/x'</script>`
const scripts = {
  'inline script': (h) => beacon(h),
  'event handler': (h) => `<img src="data:image/png;base64,AAAA" onerror="new Image().src='http://${h}/x'">`,
  'data: script': (h) => `<script src="data:text/javascript,new Image().src='http://${h}/x'"></script>`,
  'script in sandbox="" srcdoc without own policy': (h) => `<iframe sandbox="" srcdoc="${attr(beacon(h))}"></iframe>`,
  'script in unsandboxed srcdoc without own policy': (h) => `<iframe srcdoc="${attr(beacon(h))}"></iframe>`,
  'javascript: link click': (h) => `<a id="act" href="javascript:void(new Image().src='http://${h}/x')">go</a>`,
}

const results = {}
writePage('sibling-frame', box)
writeFileSync('out/pages/sibling.png', solid('c8640a'))
for (const engine of ENGINES) {
  const r = results[engine] = { renders: {}, scripts: {}, childLoosens: null, fragments: {} }
  await withContext(engine, {}, async (_, page) => {
    for (const [i, [name, html, want]] of renders.entries()) {
      await page.goto(writePage(`csp-${i}`, html))
      await sleep(500)
      const shot = PNG.sync.read(await page.screenshot())
      const [x, y] = name.includes('font') ? [10, 8] : [30, 20]
      r.renders[name] = shot.data.subarray((y * shot.width + x) * 4, (y * shot.width + x) * 4 + 3).toString('hex') === want
    }
  })
  for (const [name, make] of Object.entries(scripts)) {
    const row = r.scripts[name] = {}
    for (const [variant, csp] of [['policy', CSP], ['noPolicy', '']]) {
      const sink = await sinkhole()
      await withContext(engine, { proxy: { server: `socks5://127.0.0.1:${sink.port}` } }, async (_, page) => {
        await page.goto(writePage('csp-script', doc(make('script.sinkhole.test'), { csp })))
        await sleep(500)
        if (name.includes('click')) await page.click('#act', { noWaitAfter: true })
        await sleep(700)
      })
      row[variant] = sink.log.some((e) => String(e.host).startsWith('script.')) ? 'ran' : 'did not run'
      sink.close()
    }
  }
  {
    // a child policy must not be able to widen what the parent forbids
    const sink = await sinkhole()
    await withContext(engine, { proxy: { server: `socks5://127.0.0.1:${sink.port}` } }, async (_, page) => {
      const child = doc('<img src="http://loosen.sinkhole.test/x">', { csp: 'default-src *; img-src *' })
      await page.goto(writePage('csp-loosen', framePage(`sandbox="" srcdoc="${attr(child)}"`, {})))
      await sleep(1200)
    })
    r.childLoosens = sink.log.some((e) => String(e.host).startsWith('loosen.'))
    sink.close()
  }
  // in-page fragment links, in the top document, a shadow root and a srcdoc frame
  await withContext(engine, {}, async (_, page) => {
    const tall = (id) => `<a id="${id}" href="#t" style="display:block;height:20px">jump</a><div style="height:600px"></div><div id="t">target</div><div style="height:600px"></div>`
    for (const [name, variant] of [['top', null], ['srcdoc, bare #t', '#t'], ['srcdoc, about:srcdoc#t', 'about:srcdoc#t']]) {
      const inner = doc(tall('a').replace('href="#t"', `href="${variant}"`))
      await page.goto(writePage('csp-fragment', variant ? doc(`<iframe name="c" sandbox="" style="width:300px;height:200px" srcdoc="${attr(inner)}"></iframe>`) : doc(tall('a'))))
      await sleep(400)
      const frame = () => (variant ? page.frames()[1] : page.mainFrame())
      try {
        if (variant) await page.mouse.click(20, 18); else await page.click('#a')
        await sleep(800)
        await page.screenshot({ path: `out/shots/fragment-${engine}-${r.fragments ? Object.keys(r.fragments).length : 0}.png` })
        r.fragments[name] = await within(3000, frame().evaluate(() => ({ url: location.href.replace(/^file:.*\//, 'file:'), scrollY: Math.round(scrollY), text: document.body.innerText.slice(0, 20) })))
      } catch (e) { r.fragments[name] = e.message.split('\n')[0] }
    }
  })
}
writeFileSync('out/csp.json', JSON.stringify(results, null, 1))
console.log(JSON.stringify(results, null, 1))
