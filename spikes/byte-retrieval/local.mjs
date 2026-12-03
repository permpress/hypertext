// Share of local test resources each method returns, with scripts and cookies on or off.
import { writeFileSync } from 'node:fs'
import { launch, sleep } from './cdp.mjs'
import { openTab } from './tab.mjs'
import { site as startSite } from './fixtures.mjs'
import { mainCases, swCases, cacheCases } from './cases.mjs'
import { ask, eagerStore } from './probe.mjs'
import { candidates } from './cookie-methods.mjs'

const BLOCK = candidates['profile preference: block cookies'].prefs
const DURABLE = { maxTotalBufferSize: 1 << 30, maxResourceBufferSize: 1 << 29 }
const site = await startSite()
const rows = []
const meta = {}

async function blobUrls(tab, cases) {
  for (const c of cases.filter((c) => c.blob)) {
    const r = await tab.send('Runtime.evaluate',
      { expression: `document.getElementById('${c.blob}')?.src ?? ''`, returnByValue: true })
    c.url = r.result.value || c.url
  }
}

// Not one of the three methods: an isolated world reading a blob: URL itself.
async function worldRead(tab, url, expected) {
  const { frameTree } = await tab.send('Page.getFrameTree')
  const { executionContextId } = await tab.send('Page.createIsolatedWorld', { frameId: frameTree.frame.id })
  try {
    const r = await tab.send('Runtime.evaluate', { contextId: executionContextId, awaitPromise: true, returnByValue: true,
      expression: `fetch(${JSON.stringify(url)}).then(r => r.arrayBuffer()).then(b => btoa(String.fromCharCode(...new Uint8Array(b))))` }, tab.sessionId, 5000)
    if (r.exceptionDetails) return 'fail: ' + r.exceptionDetails.text
    return expected && Buffer.from(r.result.value, 'base64').equals(expected) ? 'exact' : 'differs'
  } catch (e) { return `fail: ${e.message}` }
}

async function record(run, tab, cases, bodies) {
  const frames = await tab.frames()
  for (const c of cases) {
    const row = { ...run, ...await ask(tab, frames, bodies, site, c, { timeout: 15000 }) }
    if (c.blob) row.world = await worldRead(tab, c.url, c.expected ?? site.state.served.get(c.finalUrl))
    if (c.skipShare) row.skipShare = true
    rows.push(row)
  }
}

for (const durable of [false, true]) {
  for (const javascript of [true, false]) {
    for (const cookies of ['on', 'off']) {
      const run = { javascript, cookies, durable }
      const options = { javascript, durable: durable ? DURABLE : undefined, serviceWorkers: true }
      const prefs = cookies === 'off' ? BLOCK : undefined

      // Main page.
      site.reset()
      let browser = await launch({ prefs })
      meta.chrome = browser.version.product
      let store = eagerStore()
      let tab = await openTab(browser, { ...options, eager: store.eager })
      await tab.goto(`${site.A}/main.html`, { quietMs: 1500 })
      const cases = mainCases(site).filter((c) => javascript || !c.needsJs)
      await blobUrls(tab, cases)
      await record({ ...run, scenario: 'main' }, tab, cases, store.bodies)
      meta[`sessions js=${javascript}`] = [...tab.sessions.values()].map((s) => s.type).sort()
      meta[`setupErrors ${JSON.stringify(run)}`] = [...new Set(tab.setupErrors)]
      meta.audioRanges = site.state.log.filter((l) => l.url.endsWith('.wav')).map((l) => `${l.url.split('/').pop()} ${l.range}`)
      await browser.close()

      // Service worker: only a running page script can register one.
      if (javascript) {
        site.reset()
        browser = await launch({ prefs })
        store = eagerStore()
        tab = await openTab(browser, { ...options, eager: store.eager })
        await tab.goto(`${site.A}/sw-setup.html`)
        await sleep(1500)
        const registered = site.state.log.some((l) => l.url.endsWith('/sw.js'))
        meta[`service worker registered, cookies ${cookies}`] = registered
        if (registered) {
          store.bodies.clear()
          tab.requests.length = 0
          await tab.goto(`${site.A}/sw/page.html`)
          await record({ ...run, scenario: 'service worker' }, tab, swCases(site), store.bodies)
        }
        await browser.close()
      }

      // Caches, in the default context of an on-disk profile.
      for (const scenario of ['second page, same tab', 'second page, new tab', 'reload']) {
        site.reset()
        browser = await launch({ prefs })
        store = eagerStore()
        tab = await openTab(browser, { ...options, eager: store.eager })
        await tab.goto(`${site.A}/cache1.html`)
        if (scenario === 'second page, same tab') {
          const old = tab.requests.filter((r) => r.url.includes('/c/'))
          tab.requests.length = 0
          store.bodies.clear()
          await tab.goto(`${site.A}/cache2.html`)
          // Can the previous document's bodies still be read after navigating away?
          let kept = 0
          for (const r of old) {
            try { await tab.send('Network.getResponseBody', { requestId: r.requestId }, r.sessionId); kept++ } catch {}
          }
          meta[`previous page bodies after navigation ${JSON.stringify(run)}`] = `${kept}/${old.length}`
        } else if (scenario === 'second page, new tab') {
          await tab.close()
          store = eagerStore()
          tab = await openTab(browser, { ...options, eager: store.eager })
          await tab.goto(`${site.A}/cache2.html`)
        } else {
          await tab.goto(`${site.A}/cache2.html`)
          store.bodies.clear()
          tab.requests.length = 0
          await tab.send('Page.reload')
          await sleep(300)
          await tab.settle()
        }
        // The first load defines the expected bytes.
        await record({ ...run, scenario }, tab, cacheCases(site), store.bodies)
        await browser.close()
      }
      console.error('done', JSON.stringify(run))
    }
  }
}
site.close()
writeFileSync(process.env.OUT ?? 'local-results.json', JSON.stringify({ meta, rows }, null, 1))
