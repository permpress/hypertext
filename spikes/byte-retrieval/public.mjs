// Loads well-known public pages live and prints counts only. No body is written to disk by
// this script, and Chrome's temporary profile (with its cache) is deleted after each load.
import { writeFileSync } from 'node:fs'
import { launch } from './cdp.mjs'
import { openTab } from './tab.mjs'
import { responseBody, resourceContent, networkLoad, sha } from './methods.mjs'
import { candidates } from './cookie-methods.mjs'

const PAGES = [
  'https://example.com/',
  'https://en.wikipedia.org/wiki/Web_archiving',
  'https://developer.mozilla.org/en-US/docs/Web/HTTP',
  'https://www.w3.org/TR/png-3/',
  'https://news.ycombinator.com/',
  'https://github.com/about',
  'https://www.bbc.com/news',
  'https://www.theguardian.com/international',
  'https://www.nasa.gov/',
  'https://web.dev/',
]
// Only what a saved file would carry is asked for again.
const SAVED = new Set(['Document', 'Stylesheet', 'Image', 'Font', 'Media'])
const RUNS = [
  { javascript: true, cookies: 'on' },
  { javascript: true, cookies: 'off' },
  { javascript: false, cookies: 'off' },
]
const BLOCK = candidates['profile preference: block cookies'].prefs

const reason = (r) => r.error.replace(/https?:\S+/g, '').slice(0, 60)
const results = []
for (const page of process.argv.length > 2 ? process.argv.slice(2) : PAGES) {
  for (const run of RUNS) {
    const browser = await launch({ prefs: run.cookies === 'off' ? BLOCK : undefined })
    const out = { page, ...run }
    const bodies = new Map()
    try {
      const tab = await openTab(browser, { javascript: run.javascript,
        durable: { maxTotalBufferSize: 1 << 29, maxResourceBufferSize: 1 << 27 },
        eager: async (r, send) => {
          if (SAVED.has(r.type) || r.type === 'Script') bodies.set(r, await responseBody(send, r.requestId, 15000))
        } })
      out.settled = await tab.goto(page, { quietMs: 2000, maxMs: 25000 })
      await tab.drain()
      const log = [...tab.requests]
      const frames = await tab.frames()
      const mainId = (await tab.send('Page.getFrameTree')).frameTree.frame.id
      const wanted = new Map()
      for (const r of log) {
        if (SAVED.has(r.type) && r.method === 'GET' && !r.redirected && /^(https?|blob):/.test(r.url)) {
          if (!wanted.has(`${r.frameId} ${r.url}`)) wanted.set(`${r.frameId} ${r.url}`, r)
        }
      }
      const rows = []
      for (const r of wanted.values()) {
        const frame = frames.get(r.frameId) ?? frames.get(mainId)
        const on = (s) => (m, a, t) => tab.send(m, a, s, t)
        const eager = bodies.get(r) ?? { error: r.failed ? 'request failed' : r.done ? 'not asked' : 'still loading' }
        const late = await responseBody(on(r.sessionId), r.requestId, 15000)
        const content = await resourceContent(on(frame.sessionId), frame.frameId, r.url, 15000)
        const load = await networkLoad(on(frame.sessionId), frame.frameId, r.url,
          { disableCache: false, includeCredentials: true }, 15000)
        // Without a known server body, the body Chrome reported at load time is the reference.
        const compare = (got) => got.error ? 'failed'
          : !got.bytes.length ? 'empty'
          : eager.error ? 'got, no reference'
          : sha(got.bytes) === sha(eager.bytes) ? 'same' : 'differs'
        const usable = (got) => !got.error && got.bytes.length > 0 && (got.status ?? 200) < 400
        const ladder = usable(eager) ? 'getResponseBody' : usable(content) ? 'getResourceContent'
          : usable(load) ? 'loadNetworkResource' : 'none'
        // Nothing to retrieve: the status forbids a body, or no byte of one ever arrived.
        const noBody = r.status === 204 || (r.done && !r.failed && !r.dataLength && !eager.error &&
          !eager.bytes.length && !(load.bytes?.length))
        rows.push({ noBody, received: r.dataLength ?? 0, type: r.type, cross: new URL(r.url).origin !== new URL(page).origin,
          memory: !!r.fromMemoryCache, oop: frame.sessionId !== tab.sessionId, failedLoad: !!r.failed,
          status: r.status, eager: eager.error ? 'failed' : eager.bytes.length ? 'got' : 'empty',
          late: compare(late), content: compare(content), load: compare(load), ladder,
          errors: { eager: eager.error && reason(eager), late: late.error && reason(late),
            content: content.error && reason(content), load: load.error && reason(load) } })
      }
      // The isolated-world read, on every frame of a live page.
      let read = 0
      let text = 0
      for (const f of frames.values()) {
        try {
          const { executionContextId } = await tab.send('Page.createIsolatedWorld', { frameId: f.frameId }, f.sessionId, 5000)
          const r = await tab.send('Runtime.evaluate', { contextId: executionContextId, returnByValue: true,
            expression: '({n: document.querySelectorAll("*").length, t: document.body?.innerText.length ?? 0})' }, f.sessionId, 10000)
          if (r.result.value.n) read++
          if (f.frameId === mainId) text = r.result.value.t
        } catch {}
      }
      const all = tab.requests
      Object.assign(out, { requests: log.length, frames: frames.size, framesRead: read, mainTextLength: text,
        outOfProcessFrames: [...tab.sessions.values()].filter((s) => s.type === 'iframe').length,
        workers: [...tab.sessions.values()].filter((s) => s.type === 'worker').length,
        requestsSentWithCookie: all.filter((r) => r.sentCookie).length,
        cookiesStored: (await browser.cdp.send('Storage.getCookies')).cookies.length,
        setupErrors: tab.setupErrors.length, rows })
    } catch (e) { out.error = e.message.slice(0, 100) }
    results.push(out)
    console.error(page, JSON.stringify(run), out.error ?? `${out.rows.length} resources`)
    await browser.close()
  }
}
writeFileSync(process.env.OUT ?? 'public-results.json', JSON.stringify(results))
