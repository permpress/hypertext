// Drives Chrome (the harness driver and sinkhole) and Firefox and WebKit (Playwright's cached builds).
// Pages are served by request interception, so a page can come with response headers and no socket.
import { setTimeout as sleep } from 'node:timers/promises'
import { withIsolatedChrome } from '../../../packages/harness/src/chrome.ts'
import { startSinkhole } from '../../../packages/harness/src/sinkhole.ts'
import { firefox, webkit } from '../../../packages/harness/node_modules/playwright-core/index.mjs'

export const PAGE_URL = 'http://hostile.test/page'
const SETTLE_MS = 350

/** Flat tokens of the light tree, as CDP reports it without running page code. */
export function truthTokens(documentNode) {
  const out = []
  const html = documentNode.children.find((c) => c.nodeType === 1)
  const rec = (n, d) => {
    if (n.nodeType === 1) {
      const attrs = n.attributes ?? []
      const open = (n.shadowRoots ?? []).some((r) => r.shadowRootType === 'open')
      out.push(d, 1, n.localName, n.nodeName === n.localName ? 'other' : 'html', open ? 1 : 0, attrs.length / 2, ...attrs)
      for (const c of n.children ?? []) rec(c, d + 1)
    } else if (n.nodeType === 3) out.push(d, 3, n.nodeValue)
  }
  rec(html, 0)
  return out
}

/** Chrome: `use({ open, version })`; `open(page)` returns a tab. */
export async function withChrome(use) {
  const sinkhole = await startSinkhole()
  try {
    return await withIsolatedChrome({ proxyPort: sinkhole.port, timeLimitMs: 3_000_000 }, async (devTools) => {
      const version = (await devTools.send('Browser.getVersion')).product
      const events = []
      devTools.listen((e) => events.push(e))
      const open = async ({ html, headers = {}, early = [], waitMs = 0 }) => {
        const { targetId } = await devTools.send('Target.createTarget', { url: 'about:blank' })
        const { sessionId } = await devTools.send('Target.attachToTarget', { targetId, flatten: true })
        const send = (m, p) => devTools.send(m, p ?? {}, sessionId)
        const requests = []
        await send('Page.enable')
        await send('Runtime.enable')
        await send('Fetch.enable', { patterns: [{ urlPattern: '*' }] })
        for (const source of early) await send('Page.addScriptToEvaluateOnNewDocument', { source })
        const errors = []
        devTools.listen(({ method, params, sessionId: s }) => {
          if (s !== sessionId) return
          if (method === 'Fetch.requestPaused') {
            if (params.request.url === PAGE_URL) {
              const responseHeaders = [{ name: 'Content-Type', value: 'text/html; charset=utf-8' }, ...Object.entries(headers).map(([name, value]) => ({ name, value }))]
              send('Fetch.fulfillRequest', { requestId: params.requestId, responseCode: 200, responseHeaders, body: Buffer.from(html).toString('base64') }).catch(() => {})
            } else {
              requests.push(params.request.url.slice(0, 80))
              send('Fetch.failRequest', { requestId: params.requestId, errorReason: 'BlockedByClient' }).catch(() => {})
            }
          } else if (method === 'Runtime.exceptionThrown') errors.push(params.exceptionDetails.exception?.description?.slice(0, 120) ?? params.exceptionDetails.text)
        })
        let loadedResolve
        const loaded = new Promise((r) => (loadedResolve = r))
        devTools.listen(({ method, sessionId: s }) => { if (s === sessionId && method === 'Page.loadEventFired') loadedResolve() })
        await send('Page.navigate', { url: PAGE_URL })
        await Promise.race([loaded, sleep(15_000)])
        await sleep(SETTLE_MS + waitMs)
        const evaluateIn = async (expression, contextId) => {
          let timer
          const guard = new Promise((_, rej) => {
            timer = setTimeout(() => { send('Runtime.terminateExecution').catch(() => {}); rej(new Error('timeout')) }, 12_000)
          })
          try {
            const r = await Promise.race([send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, contextId }), guard])
            if (r.exceptionDetails) return { error: (r.exceptionDetails.exception?.description ?? r.exceptionDetails.text).split('\n')[0].slice(0, 160) }
            return { value: r.result.value }
          } catch (e) {
            return { error: e.message }
          } finally { clearTimeout(timer) }
        }
        return {
          requests,
          errors,
          evaluate: (expression) => evaluateIn(expression),
          walk: (expression) => evaluateIn(expression),
          async evaluateIsolated(expression) {
            const { frameTree } = await send('Page.getFrameTree')
            const { executionContextId } = await send('Page.createIsolatedWorld', { frameId: frameTree.frame.id, worldName: 'e10' })
            return evaluateIn(expression, executionContextId)
          },
          async truth() {
            const { root } = await send('DOM.getDocument', { depth: -1, pierce: true })
            return truthTokens(root)
          },
          send,
          close: () => devTools.send('Target.closeTarget', { targetId }).catch(() => {}),
        }
      }
      return use({ open, version, name: 'chrome' })
    })
  } finally {
    await sinkhole.close()
  }
}

/** Firefox or WebKit through Playwright behind the sinkhole. */
export async function withPlaywright(engine, use) {
  const launcher = { firefox, webkit }[engine]
  const sinkhole = await startSinkhole()
  const browser = await launcher.launch({ headless: true, proxy: { server: `socks5://127.0.0.1:${sinkhole.port}` } })
  try {
    const open = async ({ html, headers = {}, early = [], waitMs = 0, run }) => {
      const context = await browser.newContext()
      const requests = []
      await context.route('**/*', (route) => {
        if (route.request().url() === PAGE_URL) route.fulfill({ status: 200, headers: { 'content-type': 'text/html; charset=utf-8', ...headers }, body: html })
        else { requests.push(route.request().url().slice(0, 80)); route.abort() }
      })
      const page = await context.newPage()
      for (const source of early) await page.addInitScript(source)
      // A poisoned Array iterator makes Playwright's own evaluate return nothing, so the walk is
      // started from the page by a timer and reports through console.log, as one string.
      let lastWire
      page.on('console', (m) => { const t = m.text(); if (t.startsWith('__WIRE__')) lastWire = t.slice(8); else if (t.startsWith('__ERR__')) lastWire = t })
      if (run) {
        const WIRE = `function toWire(r){var s='',t=r.tokens,n=r.length;for(var i=0;i<n;i++){var v=t[i];s+=typeof v==='string'?'s'+v.length+':'+v:typeof v==='number'?'n'+v+';':'o'+typeof v+';'}var f=r.flags,m=f?(typeof f.n==='number'?f.n:f.length):0,w='';for(var j=0;j<m;j++){var x=f[j];w+=typeof x==='string'?x.length+':'+x:'0:'}return 'L'+n+';'+s+'F'+m+';'+w+'R'+(typeof r.realm==='string'?r.realm.length+':'+r.realm:'0:')}`
        await page.addInitScript(`(() => { const log = console.log.bind(console), later = setTimeout, listen = addEventListener.bind(window); ${WIRE}; listen('load', () => later(() => { try { const r = ${run}; log('__WIRE__' + toWire(r)) } catch (e) { log('__ERR__' + (e && e.name) + ': ' + (e && e.message)) } }, 400)) })()`)
      }
      const errors = []
      page.on('pageerror', (e) => errors.push(String(e.message).slice(0, 120)))
      await page.goto(PAGE_URL, { waitUntil: 'load', timeout: 20_000 })
      await sleep(SETTLE_MS + waitMs)
      const evaluate = async (expression) => {
        let timer
        const guard = new Promise((_, rej) => { timer = setTimeout(() => rej(new Error('timeout')), 12_000) })
        try { return { value: await Promise.race([page.evaluate(expression), guard]) } } catch (e) { return { error: String(e.message).split('\n')[0].slice(0, 160) } } finally { clearTimeout(timer) }
      }
      const walk = async () => {
        for (let i = 0; i < 160 && lastWire === undefined; i++) await sleep(50)
        if (lastWire === undefined) return { error: 'no result message' }
        if (lastWire.startsWith('__ERR__')) return { error: lastWire.slice(7).slice(0, 160) }
        return { value: fromWire(lastWire) }
      }
      return { requests, errors, evaluate, walk, evaluateIsolated: async () => ({ error: 'no isolated world' }), truth: async () => undefined, close: () => context.close().catch(() => {}) }
    }
    return await use({ open, version: `${engine} ${browser.version()}`, name: engine })
  } finally {
    await browser.close()
    await sinkhole.close()
  }
}

export const withEngine = (name, use) => (name === 'chrome' ? withChrome(use) : withPlaywright(name, use))

/** Reads what `toWire` wrote: length, tokens, flags and realm. */
function fromWire(text) {
  let at = 0
  const number = (end) => { const i = text.indexOf(end, at); const v = text.slice(at, i); at = i + 1; return v }
  at = 1
  const length = Number(number(';'))
  const tokens = []
  for (let i = 0; i < length; i++) {
    const kind = text[at++]
    if (kind === 's') { const len = Number(number(':')); tokens.push(text.slice(at, at + len)); at += len } else if (kind === 'n') tokens.push(Number(number(';')))
    else tokens.push(`<${number(';')}>`)
  }
  at++
  const count = Number(number(';'))
  const flags = []
  for (let i = 0; i < count; i++) { const len = Number(number(':')); flags.push(text.slice(at, at + len)); at += len }
  at++
  const rl = Number(number(':'))
  return { tokens, length, flags, realm: rl ? text.slice(at, at + rl) : undefined }
}
