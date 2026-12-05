// Chrome through the harness driver and sinkhole; Firefox and WebKit through Playwright's cached builds
// behind the same sinkhole. Every address is answered from the in-memory site, so nothing leaves the machine.
import { setTimeout as sleep } from 'node:timers/promises'
import { withIsolatedChrome } from '../../../packages/harness/src/chrome.ts'
import { startSinkhole } from '../../../packages/harness/src/sinkhole.ts'
import { firefox, webkit } from '../../../packages/harness/node_modules/playwright-core/index.mjs'

const SETTLE_MS = 300
const VIEWPORT = { width: 600, height: 400 }

export async function withChrome(site, use) {
  const sinkhole = await startSinkhole()
  try {
    return await withIsolatedChrome({ proxyPort: sinkhole.port, timeLimitMs: 3_000_000 }, async (devTools) => {
      const version = (await devTools.send('Browser.getVersion')).product
      const sessions = new Map() // sessionId -> tab record
      const cdpSheets = new Map() // tab id -> events
      devTools.listen(({ method, params, sessionId }) => {
        const tab = sessions.get(sessionId)
        if (!tab) return
        if (method === 'Fetch.requestPaused') {
          const r = site.respond(params.request.url)
          tab.requested.push(params.request.url)
          devTools.send('Fetch.fulfillRequest', { requestId: params.requestId, responseCode: r.status, responseHeaders: Object.entries(r.headers).map(([name, value]) => ({ name, value })), body: Buffer.from(r.body).toString('base64') }, sessionId).catch(() => {})
        } else if (method === 'CSS.styleSheetAdded') tab.sheetEvents.push({ sessionId, header: params.header })
        else if (method === 'Target.attachedToTarget') {
          const child = params.sessionId
          sessions.set(child, tab)
          const go = async () => {
            await devTools.send('Fetch.enable', { patterns: [{ urlPattern: '*' }] }, child)
            await devTools.send('DOM.enable', {}, child)
            await devTools.send('CSS.enable', {}, child)
            await devTools.send('Runtime.runIfWaitingForDebugger', {}, child)
          }
          go().catch(() => {})
        }
      })
      const open = async (url) => {
        const { targetId } = await devTools.send('Target.createTarget', { url: 'about:blank' })
        const { sessionId } = await devTools.send('Target.attachToTarget', { targetId, flatten: true })
        const tab = { sheetEvents: [], requested: [] }
        sessions.set(sessionId, tab)
        const send = (m, p) => devTools.send(m, p ?? {}, sessionId)
        await send('Page.enable')
        await send('Runtime.enable')
        await send('DOM.enable')
        await send('CSS.enable')
        await send('Fetch.enable', { patterns: [{ urlPattern: '*' }] })
        await send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true })
        await send('Emulation.setDeviceMetricsOverride', { ...VIEWPORT, deviceScaleFactor: 1, mobile: false })
        let done
        const loaded = new Promise((r) => (done = r))
        devTools.listen(({ method, sessionId: s }) => { if (s === sessionId && method === 'Page.loadEventFired') done() })
        await send('Page.navigate', { url })
        await Promise.race([loaded, sleep(15_000)])
        await sleep(SETTLE_MS)
        return {
          requested: tab.requested,
          send,
          async evaluate(expression) {
            const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
            if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text)
            return r.result.value
          },
          async screenshot() { return Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).data, 'base64') },
          /** The harness's own reading: the text of each sheet the debugger reports, frames in other processes included. */
          async truthSheets() {
            const out = []
            for (const { sessionId: s, header } of tab.sheetEvents) {
              if (header.origin !== 'regular') continue
              try {
                const { text } = await devTools.send('CSS.getStyleSheetText', { styleSheetId: header.styleSheetId }, s ?? sessionId)
                out.push({ text, base: header.sourceURL, isConstructed: header.isConstructed })
              } catch (e) { out.push({ text: undefined, base: header.sourceURL, error: String(e.message).slice(0, 80), isConstructed: header.isConstructed }) }
            }
            return out
          },
          async close() { await devTools.send('Target.closeTarget', { targetId }).catch(() => {}) },
        }
      }
      return use({ open, version: `Chrome ${version}`, name: 'chrome', heap: async () => { await devTools.send('HeapProfiler.collectGarbage').catch(() => {}) } })
    })
  } finally {
    await sinkhole.close()
  }
}

export async function withPlaywright(engine, site, use) {
  const launcher = { firefox, webkit }[engine]
  const sinkhole = await startSinkhole()
  const browser = await launcher.launch({ headless: true, proxy: { server: `socks5://127.0.0.1:${sinkhole.port}` } })
  try {
    const open = async (url) => {
      const context = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: 1 })
      const requested = []
      await context.route('**/*', (route) => {
        const u = route.request().url()
        requested.push(u)
        const r = site.respond(u)
        route.fulfill({ status: r.status, headers: r.headers, body: r.body })
      })
      const page = await context.newPage()
      await page.goto(url, { waitUntil: 'load', timeout: 20_000 })
      await sleep(SETTLE_MS)
      return {
        requested,
        evaluate: (expression) => page.evaluate(expression),
        screenshot: () => page.screenshot(),
        truthSheets: async () => undefined,
        close: () => context.close().catch(() => {}),
      }
    }
    return await use({ open, version: `${engine} ${browser.version()}`, name: engine, heap: async () => {} })
  } finally {
    await browser.close()
    await sinkhole.close()
  }
}

export const withEngine = (name, site, use) => (name === 'chrome' ? withChrome(site, use) : withPlaywright(name, site, use))
