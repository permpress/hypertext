// Drives Chrome (the harness driver and sinkhole), and Firefox and WebKit (Playwright's cached builds).
import { readFileSync } from 'node:fs'
import { setTimeout as sleep } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'
import { withIsolatedChrome } from '../../../packages/harness/src/chrome.ts'
import { startSinkhole } from '../../../packages/harness/src/sinkhole.ts'
import { firefox, webkit } from '../../../packages/harness/node_modules/playwright-core/index.mjs'

export const LIB = readFileSync(new URL('./page-lib.js', import.meta.url), 'utf8')

/** Chrome: `use({ blank, load, devTools, sinkhole })`. */
export async function withChrome(use, { timeLimitMs = 3_000_000 } = {}) {
  const sinkhole = await startSinkhole()
  try {
    return await withIsolatedChrome({ proxyPort: sinkhole.port, timeLimitMs }, async (devTools) => {
      const version = (await devTools.send('Browser.getVersion')).product
      const events = []
      devTools.listen((e) => events.push(e))
      const open = async (url, { noScript = false } = {}) => {
        const { targetId } = await devTools.send('Target.createTarget', { url: 'about:blank' })
        const { sessionId } = await devTools.send('Target.attachToTarget', { targetId, flatten: true })
        for (const d of ['Page', 'Network', 'Runtime', 'Debugger']) await devTools.send(`${d}.enable`, {}, sessionId)
        await devTools.send('Debugger.setSkipAllPauses', { skip: true }, sessionId)
        if (noScript) await devTools.send('Emulation.setScriptExecutionDisabled', { value: true }, sessionId)
        const log = { requests: [], scripts: [], dialogs: [], console: [] }
        const stop = []
        devTools.listen(({ method, params, sessionId: s }) => {
          if (s !== sessionId) return
          if (method === 'Network.requestWillBeSent') {
            const u = params.request.url
            if (params.type !== 'Document' && !/^(data|about):/.test(u)) log.requests.push(`${params.type} ${u.slice(0, 100)}`)
            else if (params.type === 'Document' && u !== url && !/^(data|about):/.test(u)) log.requests.push(`Document ${u.slice(0, 100)}`)
          } else if (method === 'Debugger.scriptParsed') {
            if (params.url && params.url !== '' && !params.url.startsWith('chrome') ) log.scripts.push(params.url.slice(0, 80))
            else if (params.embedderName && params.hasSourceURL === false && params.executionContextAuxData?.isDefault !== false && params.startLine !== undefined && params.embedderName === url) log.scripts.push(`inline ${params.embedderName.slice(0, 60)}`)
          } else if (method === 'Page.javascriptDialogOpening') {
            log.dialogs.push(params.message)
            devTools.send('Page.handleJavaScriptDialog', { accept: false }, sessionId).catch(() => {})
          } else if (method === 'Runtime.consoleAPICalled') log.console.push(params.type)
          else if (method === 'Page.loadEventFired') stop.forEach((f) => f())
        })
        const loaded = new Promise((r) => stop.push(r))
        if (url !== 'about:blank') {
          await devTools.send('Page.navigate', { url }, sessionId)
          await Promise.race([loaded, sleep(15_000)])
        }
        const evaluate = async (expression) => {
          const r = await Promise.race([
            devTools.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, sessionId),
            sleep(25_000).then(() => { throw new Error('evaluate timed out') }),
          ])
          if (r.exceptionDetails) throw new Error(`page error: ${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text}`)
          return r.result.value
        }
        return { evaluate, log, sessionId, close: () => devTools.send('Target.closeTarget', { targetId }).catch(() => {}) }
      }
      return use({ open, version, devTools, sinkhole, name: 'chrome' })
    })
  } finally {
    await sinkhole.close()
  }
}

/** Firefox or WebKit through Playwright, behind the sinkhole; everything outside file:, data: and about: is aborted. */
export async function withPlaywright(engine, use, { javaScriptEnabled = true } = {}) {
  const launcher = { firefox, webkit }[engine]
  const sinkhole = await startSinkhole()
  const browser = await launcher.launch({ headless: true, proxy: { server: `socks5://127.0.0.1:${sinkhole.port}` } })
  try {
    const context = await browser.newContext({ javaScriptEnabled })
    const aborted = []
    await context.route(/^(?!file:|data:|about:)/, (route) => {
      aborted.push(route.request().url().slice(0, 100))
      route.abort()
    })
    const open = async (url) => {
      const page = await context.newPage()
      const log = { requests: [], scripts: [], dialogs: [], console: [] }
      page.on('request', (r) => { if (!/^(file|data|about):/.test(r.url())) log.requests.push(`${r.resourceType()} ${r.url().slice(0, 100)}`) })
      page.on('console', (m) => log.console.push(m.type()))
      page.on('pageerror', () => log.console.push('exception'))
      page.on('dialog', (d) => { log.dialogs.push(d.message()); d.dismiss().catch(() => {}) })
      await page.goto(url, { waitUntil: 'load', timeout: 20_000 })
      return { evaluate: (expression) => page.evaluate(expression), log, close: () => page.close() }
    }
    return await use({ open, version: `${engine} ${browser.version()}`, sinkhole, aborted, name: engine })
  } finally {
    await browser.close()
    await sinkhole.close()
  }
}

export const withEngine = (name, use, options) => (name === 'chrome' ? withChrome(use, options) : withPlaywright(name, use, options))
export const fileUrl = (path) => pathToFileURL(path).href
