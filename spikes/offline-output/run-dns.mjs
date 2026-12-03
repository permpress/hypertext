// Gate 5: name lookups without a proxy, read from each browser's own network log.
// A proxy resolves names itself, so a browser behind the sinkhole never looks them up.
import { readdirSync, readFileSync, rmSync, writeFileSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { sleep, withContext, writePage } from './lib/browsers.mjs'
import { attr, CSP, doc } from './lib/good.mjs'

const run = Date.now().toString(36)
const OFF = '<meta http-equiv="x-dns-prefetch-control" content="off">'
// [body, head] for a given address
const cases = {
  'img (control: a real load)': (u) => [`<img src="${u}">`, ''],
  preconnect: (u) => ['', `<link rel="preconnect" href="${u}">`],
  'dns-prefetch': (u) => ['', `<link rel="dns-prefetch" href="${u}">`],
  'plain link, never clicked': (u) => [`<a href="${u}">link</a>`, ''],
  'plain https link, never clicked': (u) => [`<a href="${u.replace('http:', 'https:')}">link</a>`, ''],
  'plain link, prefetch control off': (u) => [`<a href="${u}">link</a>`, OFF],
  'dns-prefetch, prefetch control off': (u) => ['', `${OFF}<link rel="dns-prefetch" href="${u}">`],
  'preconnect, prefetch control off': (u) => ['', `${OFF}<link rel="preconnect" href="${u}">`],
}
const results = []
for (const engine of ['chromium', 'firefox']) {
  for (const prefs of engine === 'firefox' ? ['playwright default', 'prefetch prefs forced on'] : ['default']) {
    for (const [i, [name, make]] of Object.entries(cases).entries()) {
      for (const where of ['top', 'sandboxed frame']) for (const csp of [CSP, '']) {
        const host = `n${results.length}-${i}-${run}.sinkhole.test`
        const [body, head] = make(`http://${host}/`)
        const page0 = doc(body, { csp, head })
        const url = writePage('dns', where === 'top' ? page0 : doc(`<iframe sandbox="" srcdoc="${attr(page0)}"></iframe>`, { csp, head: head.startsWith(OFF) ? OFF : '' }))
        const dir = mkdtempSync(path.join(tmpdir(), 'e1-netlog-'))
        const log = path.join(dir, 'net')
        const options = engine === 'chromium'
          ? { args: [`--log-net-log=${log}.json`, '--net-log-capture-mode=Everything'] }
          : { env: { ...process.env, MOZ_LOG: 'nsHostResolver:5,sync', MOZ_LOG_FILE: log },
              firefoxUserPrefs: prefs === 'playwright default' ? {} : { 'network.dns.disablePrefetch': false, 'network.dns.disablePrefetchFromHTTPS': false, 'network.prefetch-next': true, 'network.http.speculative-parallel-limit': 6 } }
        await withContext(engine, options, async (_, page) => { await page.goto(url); await sleep(2000) })
        const text = readdirSync(dir).map((f) => readFileSync(path.join(dir, f), 'utf8')).join('\n')
        let events = []
        if (engine === 'chromium') {
          const j = JSON.parse(text.trim().endsWith('}') ? text : `${text.trim().replace(/,$/, '')}]}`)
          const names = Object.fromEntries(Object.entries(j.constants.logEventTypes).map(([k, v]) => [v, k]))
          events = [...new Set(j.events.filter((e) => JSON.stringify(e.params ?? {}).includes(host)).map((e) => names[e.type]))]
        } else events = text.split('\n').filter((l) => l.includes(host)).map((l) => l.replace(/^.*?nsHostResolver /, '').replaceAll(host, 'HOST').slice(0, 90))
        const lookedUp = engine === 'chromium' ? events.some((e) => /^HOST_RESOLVER/.test(e)) : events.length > 0
        results.push({ engine, prefs, case: name, where, policy: csp ? 'proposed' : 'none', lookedUp, logBytes: text.length, events: events.slice(0, 8) })
        rmSync(dir, { recursive: true, force: true })
      }
    }
  }
}
writeFileSync('out/dns.json', JSON.stringify(results, null, 1))
for (const r of results) console.log(r.engine.padEnd(9), r.prefs.padEnd(25), r.case.padEnd(28), r.where.padEnd(16), r.policy.padEnd(9), r.lookedUp, r.logBytes)
