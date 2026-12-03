// With page scripts disabled, can a script in an isolated world still read every frame?
import { createServer } from 'node:http'
import { launch } from './cdp.mjs'
import { openTab } from './tab.mjs'

const GIF = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64')
let A, B, C
const doc = (name, extra = '') => `<!doctype html><title>${name}</title>
  <style>#text-${name}{color:rgb(1, 2, 3)}</style>
  <p id=text-${name}>marker ${name}</p><input value=preset-${name}><input type=checkbox checked>
  <div><template shadowrootmode=open><b>shadow ${name}</b></template></div>
  <img src=/img?${name} onload="document.documentElement.dataset.handler = 1">
  <noscript><i>noscript ${name}</i></noscript>
  <script>document.documentElement.dataset.ran = 1</script>${extra}`

const handle = (req, res) => {
  const path = req.url.split('?')[0]
  const pages = {
    '/page': () => doc('top', `<iframe src=/same></iframe><iframe src=${B}/cross></iframe>
      <iframe sandbox src=/sandboxed></iframe><iframe srcdoc="<p id=text-srcdoc>marker srcdoc</p>"></iframe>`),
    '/same': () => doc('same'),
    '/cross': () => doc('cross', `<iframe src=${A}/nested></iframe><iframe src=${C}/third></iframe>`),
    '/nested': () => doc('nested'),
    '/third': () => doc('third'),
    '/sandboxed': () => doc('sandboxed'),
  }
  if (!pages[path]) {
    res.writeHead(200, { 'content-type': 'image/gif', 'access-control-allow-origin': '*' })
    return res.end(GIF)
  }
  res.writeHead(200, { 'content-type': 'text/html' })
  res.end(pages[path]())
}

const read = `(() => {
  const p = document.querySelector('p[id^=text-]')
  const host = [...document.querySelectorAll('div')].find((d) => d.shadowRoot)
  const canvas = document.createElement('canvas')
  return {
    text: p?.textContent, color: p && getComputedStyle(p).color,
    rules: document.styleSheets[0]?.cssRules.length ?? 0,
    shadow: host?.shadowRoot.textContent,
    input: document.querySelector('input')?.value, checked: document.querySelector('input[type=checkbox]')?.checked,
    image: document.images[0]?.naturalWidth, box: p?.getBoundingClientRect().width > 0,
    noscriptRendered: !!document.querySelector('noscript i'),
    pageScriptRan: document.documentElement.dataset.ran === '1',
    handlerRan: document.documentElement.dataset.handler === '1',
    canvas: canvas.toDataURL().startsWith('data:image/png'),
    html: document.documentElement.outerHTML.length > 100,
  }
})()`

// Anything that needs the world to be called back later.
const later = {
  promise: `Promise.resolve(1)`,
  setTimeout: `new Promise((r) => setTimeout(() => r(1), 50))`,
  requestAnimationFrame: `new Promise((r) => requestAnimationFrame(() => r(1)))`,
  eventListener: `new Promise((r) => { addEventListener('x', () => r(1)); dispatchEvent(new Event('x')) })`,
  imageLoadEvent: `new Promise((r) => { const i = new Image(); i.onload = () => r(1); i.src = '/img?late' + Math.random() })`,
  mutationObserver: `new Promise((r) => { new MutationObserver(() => r(1)).observe(document.body, { attributes: true }); document.body.dataset.m = Math.random() })`,
  intersectionObserver: `new Promise((r) => new IntersectionObserver(() => r(1)).observe(document.body))`,
  fetch: `fetch('/img?fetched').then((r) => r.arrayBuffer()).then((b) => b.byteLength)`,
  fontsReady: `document.fonts.ready.then(() => 1)`,
  imageDecode: `document.images.length ? document.images[0].decode().then(() => 1) : 1`,
  blobRead: `new Blob(['x']).text()`,
  fileReader: `new Promise((r) => { const f = new FileReader(); f.onload = () => r(1); f.readAsDataURL(new Blob(['x'])) })`,
  idleCallback: `new Promise((r) => requestIdleCallback(() => r(1)))`,
  messageChannel: `new Promise((r) => { const c = new MessageChannel(); c.port1.onmessage = () => r(1); c.port2.postMessage(1) })`,
}

const servers = [createServer(handle), createServer(handle)]
for (const s of servers) await new Promise((r) => s.listen(0, '127.0.0.1', r))
A = `http://127.0.0.1:${servers[0].address().port}`
B = `http://localhost:${servers[1].address().port}`
C = `http://c.localhost:${servers[1].address().port}`

for (const javascript of [true, false]) {
  const browser = await launch()
  const tab = await openTab(browser, { javascript })
  await tab.goto(`${A}/page`)
  const frames = await tab.frames()
  const out = { javascript, chrome: browser.version.product, frames: frames.size,
    sessions: [...tab.sessions.values()].map((s) => s.type), perFrame: {} }
  for (const f of frames.values()) {
    const name = f.url.replace(A, 'A').replace(B, 'B').replace(C, 'C')
    const result = {}
    try {
      const { executionContextId } = await tab.send('Page.createIsolatedWorld',
        { frameId: f.frameId, worldName: 'probe' }, f.sessionId)
      const evaluate = async (expression, awaitPromise = false) => {
        const r = await tab.send('Runtime.evaluate',
          { expression, contextId: executionContextId, returnByValue: true, awaitPromise }, f.sessionId, 3000)
        if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description?.split('\n')[0] ?? r.exceptionDetails.text)
        return r.result.value
      }
      result.read = await evaluate(read)
      const answers = await Promise.all(Object.entries(later).map(([k, x]) =>
        evaluate(x, true).then(() => [k, 'ok'], (e) => [k, e.message.slice(0, 60)])))
      result.later = Object.fromEntries(answers)
    } catch (e) { result.error = e.message }
    out.perFrame[name] = result
  }
  // A world registered before navigation, as the driver would install the walker.
  await tab.send('Page.addScriptToEvaluateOnNewDocument', { worldName: 'early', source: `
    const mark = (k) => document.documentElement?.setAttribute('data-' + k, '1')
    mark('injected')
    document.addEventListener('DOMContentLoaded', () => mark('domcontentloaded'))
    addEventListener('load', () => mark('windowload'))
    document.addEventListener('load', () => mark('resourceload'), true)` })
  await tab.goto(`${A}/page?again`)
  const r = await tab.send('Runtime.evaluate', { expression: 'JSON.stringify(document.documentElement.dataset)', returnByValue: true })
  out.injectedOnNewDocument = r.result.value
  out.setupErrors = tab.setupErrors
  console.log(JSON.stringify(out))
  await browser.close()
}
for (const s of servers) { s.closeAllConnections(); s.close() }
