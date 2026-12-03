// Where large bodies stop being retrievable, per method, buffer setting and kind of request.
// Each single-body run asks one method only, because an oversized answer ends the connection.
import { writeFileSync } from 'node:fs'
import { launch } from './cdp.mjs'
import { openTab } from './tab.mjs'
import { site as startSite } from './fixtures.mjs'
import { responseBody, resourceContent, networkLoad, grade } from './methods.mjs'

const site = await startSite()
const RAISED = { maxTotalBufferSize: 1 << 30, maxResourceBufferSize: 1 << 29 }
const configs = { default: {}, 'raised Network.enable buffers': { network: RAISED }, 'durable messages': { durable: RAISED } }
const rows = []
const singles = [5, 9, 11, 19, 21, 50, 95, 97, 150, 201].map((mb) => [mb, 1])
const many = [[9, 15], [9, 30], [9, 60]]
const only = process.env.ONLY

function tallyInto(tally, key, result) {
  const t = (tally[key] ??= {})
  t[result] = (t[result] ?? 0) + 1
}

for (const [config, options] of Object.entries(configs)) {
  if (process.env.CONFIG && !config.startsWith(process.env.CONFIG)) continue
  for (const kind of ['img', 'fetch']) {
    for (const [mb, n] of [...singles, ...many]) {
      const methods = kind === 'img' ? ['eager', 'late', 'content', 'load'] : ['eager', 'late', 'load']
      const row = { config, kind, mb, n, tally: {} }
      if (only && !only.split(',').includes(`${mb}x${n}`)) continue
      for (const group of n === 1 ? methods.map((m) => [m]) : [methods]) {
        site.reset()
        const browser = await launch()
        const graded = new Map()
        const digest = (r, got) => grade(got, site.state.served.get(r.url))
        const tab = await openTab(browser, { ...options, eager: !group.includes('eager') ? undefined : async (r, send) => {
          if (r.url.includes('/big/')) graded.set(r, digest(r, await responseBody(send, r.requestId, 120000)))
        } })
        try {
          const urls = Array.from({ length: n }, (_, i) => `/big/${mb}/${i}.gif`)
          const body = kind === 'img' ? urls.map((u) => `<img src=${u}>`).join('')
            : `<script>window.keep = Promise.all(${JSON.stringify(urls)}.map(u => fetch(u).then(r => r.arrayBuffer()).then(b => b.byteLength)))</script>`
          site.state.page = body
          await tab.goto(`${site.A}/large.html`, { quietMs: 1500, maxMs: 120000 })
          await tab.drain()
          const frame = (await tab.send('Page.getFrameTree')).frameTree.frame.id
          const hops = tab.requests.filter((r) => r.url.includes('/big/'))
          row.requests = hops.length
          const send = (m, a, t) => tab.send(m, a, tab.sessionId, t)
          for (const method of group) {
            for (const r of hops) {
              if (method === 'eager') tallyInto(row.tally, method, graded.get(r) ?? 'fail: no answer')
              if (method === 'late') tallyInto(row.tally, method, digest(r, await responseBody(send, r.requestId, 120000)))
              if (method === 'content') tallyInto(row.tally, method, digest(r, await resourceContent(send, frame, r.url, 120000)))
              if (method === 'load') {
                const before = site.state.log.length
                tallyInto(row.tally, method, digest(r, await networkLoad(send, frame, r.url,
                  { disableCache: false, includeCredentials: true }, 120000)))
                tallyInto(row.tally, 'load went to server', site.state.log.length > before)
              }
            }
          }
        } catch (e) { tallyInto(row.tally, group.join('+'), `fail: ${e.message}`) }
        if (browser.cdp.closed) row.connection = browser.cdp.closed
        await browser.close()
      }
      rows.push(row)
      console.log(JSON.stringify(row))
    }
  }
}
site.close()
writeFileSync(process.env.OUT ?? 'large-results.json', JSON.stringify(rows, null, 1))
