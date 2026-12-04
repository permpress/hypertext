// Loads files from disk in Chrome (the repository's harness driver and sinkhole), Firefox and WebKit
// (Playwright's builds, from the local cache; nothing is downloaded). For each file it reports the
// parsed tree, and what the file did: requests, scripts compiled, console output, dialogs, and
// connections that reached a sinkhole.
import { readFileSync } from 'node:fs'
import { setTimeout as sleep } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'
import { firefox, webkit } from 'playwright-core'
import { withIsolatedChrome } from '../../../packages/harness/src/chrome.ts'
import { startSinkhole } from '../../../packages/harness/src/sinkhole.ts'

// Runs in the page. Returns the tree it parsed, then pokes every element the way a person or a
// hostile page's own events would, so that handlers that exist have a chance to run.
function probe() {
  const XHTML = 'http://www.w3.org/1999/xhtml'
  const odd = []
  const walkChildren = (parent) => {
    const children = []
    for (const child of parent.childNodes) {
      if (child.nodeType === 3) {
        const last = children[children.length - 1]
        if (typeof last === 'string') children[children.length - 1] = last + child.data
        else children.push(child.data)
      } else if (child.nodeType === 1) children.push(walk(child))
      else odd.push(`node type ${child.nodeType}`)
    }
    return children
  }
  const walk = (node) => {
    if (node.namespaceURI !== XHTML) odd.push(`namespace ${node.namespaceURI} on ${node.localName}`)
    const out = { n: node.localName, a: [...node.attributes].map((a) => [a.name, a.value]), c: walkChildren(node) }
    if (node.shadowRoot) out.s = walkChildren(node.shadowRoot)
    if (node.localName === 'iframe') {
      try {
        if (node.contentDocument) out.f = { mode: node.contentDocument.compatMode, c: walk(node.contentDocument.documentElement) }
      } catch {
        // an opaque origin: the frame cannot be read, which is the point of sandbox=""
      }
    }
    return out
  }
  const tree = walk(document.documentElement)
  const result = {
    tree,
    odd,
    doctype: document.doctype && document.doctype.name,
    mode: document.compatMode,
    charset: document.characterSet,
    elements: document.getElementsByTagName('*').length,
  }
  const poke = (doc) => {
    for (const el of doc.getElementsByTagName('*')) {
      const href = el.getAttribute('href') || ''
      const types = ['mouseover', 'mouseenter', 'pointerover', 'focus', 'error', 'load', 'toggle']
      if (el.localName !== 'a' || href.startsWith('#') || href === '') types.push('click')
      for (const type of types) el.dispatchEvent(new MouseEvent(type, { bubbles: false, cancelable: true }))
      if (el.shadowRoot) for (const inner of el.shadowRoot.querySelectorAll('*')) for (const type of types) inner.dispatchEvent(new MouseEvent(type, { bubbles: false, cancelable: true }))
      if (el.localName === 'iframe') {
        try {
          if (el.contentDocument) poke(el.contentDocument)
        } catch {}
      }
    }
  }
  poke(document)
  return result
}
// A string, because the DevTools Protocol refuses to carry a deeply nested value.
const PROBE = `JSON.stringify((${probe.toString()})())`

const hostOf = (url) => {
  try {
    return new URL(url).host
  } catch {
    return url
  }
}

/** Chrome: one browser behind a sinkhole for a list of files; calls `each(result, file)` for each. */
export async function inChrome(files, each, { timeLimitMs = 600_000, quietMs = 120 } = {}) {
  const sinkhole = await startSinkhole()
  try {
    return await withIsolatedChrome({ proxyPort: sinkhole.port, timeLimitMs }, async (devTools) => {
      const version = (await devTools.send('Browser.getVersion')).product
      let current
      devTools.listen(({ method, params, sessionId }) => {
        if (!current || sessionId !== current.sessionId) return
        if (method === 'Network.requestWillBeSent') {
          const url = params.request.url
          if (params.type === 'Document' && url === current.url) return
          if (!/^(data|about):/.test(url)) current.requests.push(`${params.type} ${url.slice(0, 120)}`)
        } else if (method === 'Debugger.scriptParsed' || method === 'Debugger.scriptFailedToParse') {
          // The probe's own evaluation has no address; a page's inline handler has the file's.
          if (params.executionContextAuxData?.isDefault !== false && params.embedderName && !params.embedderName.startsWith('chrome-error:'))
            current.scripts.push(`script from ${params.embedderName.slice(0, 80)}`)
        } else if (method === 'Runtime.consoleAPICalled') current.console.push(params.type)
        else if (method === 'Runtime.exceptionThrown') current.console.push('exception')
        else if (method === 'Page.javascriptDialogOpening') {
          current.dialogs.push(params.message)
          devTools.send('Page.handleJavaScriptDialog', { accept: false }, sessionId).catch(() => {})
        } else if (method === 'Page.loadEventFired') current.loaded?.()
      })
      for (const file of files) {
        const url = pathToFileURL(file).href
        const { targetId } = await devTools.send('Target.createTarget', { url: 'about:blank' })
        const { sessionId } = await devTools.send('Target.attachToTarget', { targetId, flatten: true })
        const result = { requests: [], scripts: [], console: [], dialogs: [], sessionId, url, error: undefined }
        const loaded = new Promise((resolve) => {
          result.loaded = resolve
        })
        current = result
        const before = sinkhole.arrivals()
        for (const domain of ['Page', 'Network', 'Runtime', 'Debugger']) await devTools.send(`${domain}.enable`, {}, sessionId)
        await devTools.send('Debugger.setSkipAllPauses', { skip: true }, sessionId)
        const nav = await devTools.send('Page.navigate', { url }, sessionId)
        if (nav.errorText) result.error = nav.errorText
        else {
          await Promise.race([loaded, sleep(15_000)])
          const answer = await devTools.send('Runtime.evaluate', { expression: PROBE, returnByValue: true }, sessionId)
          if (answer.exceptionDetails) result.error = `probe failed: ${answer.exceptionDetails.text}`
          else Object.assign(result, JSON.parse(answer.result.value))
          await sleep(quietMs)
        }
        result.connections = sinkhole.arrivals() - before
        delete result.loaded
        delete result.sessionId
        current = undefined
        await devTools.send('Target.closeTarget', { targetId }).catch(() => {})
        await each(result, file)
      }
      return version
    })
  } finally {
    await sinkhole.close()
  }
}

/** Firefox or WebKit through Playwright: a context that aborts everything but the file itself. */
export async function inPlaywright(engine, files, each, { quietMs = 120 } = {}) {
  const launcher = { firefox, webkit }[engine]
  const sinkhole = await startSinkhole()
  const browser = await launcher.launch({ headless: true, proxy: { server: `socks5://127.0.0.1:${sinkhole.port}` } })
  try {
    const context = await browser.newContext({ javaScriptEnabled: true })
    await context.route(/^(?!file:|data:|about:)/, (route) => route.abort())
    for (const file of files) {
      const url = pathToFileURL(file).href
      const page = await context.newPage()
      const result = { requests: [], scripts: [], console: [], dialogs: [], url, error: undefined }
      const before = sinkhole.arrivals()
      page.on('request', (r) => {
        if (!/^(file|data|about):/.test(r.url())) result.requests.push(`${r.resourceType()} ${r.url().slice(0, 120)}`)
      })
      page.on('console', (m) => result.console.push(`${m.type()}: ${m.text().slice(0, 100)}`))
      page.on('pageerror', (e) => result.console.push(`exception: ${String(e.message).slice(0, 80)}`))
      page.on('dialog', (d) => {
        result.dialogs.push(d.message())
        d.dismiss().catch(() => {})
      })
      try {
        await page.goto(url, { waitUntil: 'load', timeout: 20_000 })
        Object.assign(result, JSON.parse(await page.evaluate(PROBE)))
        await sleep(quietMs)
      } catch (error) {
        result.error = String(error.message).split('\n')[0]
      }
      result.connections = sinkhole.arrivals() - before
      await page.close()
      await each(result, file)
    }
    return `${engine} ${browser.version()}`
  } finally {
    await browser.close()
    await sinkhole.close()
  }
}

export const RUNNERS = { chrome: inChrome, firefox: (f, e, o) => inPlaywright('firefox', f, e, o), webkit: (f, e, o) => inPlaywright('webkit', f, e, o) }
export const readText = (path) => readFileSync(path, 'utf8')
export { hostOf }
