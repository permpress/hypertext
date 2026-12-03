// Every run gets a new profile directory that is deleted afterwards.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import * as pw from 'playwright'

export const ENGINES = ['chromium', 'firefox', 'firefox-restored', 'webkit']
// Playwright's Firefox turns off speculative connections and file-origin checks.
// This variant puts back what we understand release Firefox to ship with.
const RESTORED = { 'network.http.speculative-parallel-limit': 6, 'security.fileuri.strict_origin_policy': true,
  'network.dns.disablePrefetch': false, 'network.prefetch-next': true, 'dom.security.https_first': true }
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
export const tempProfile = () => mkdtempSync(path.join(tmpdir(), 'e1-profile-'))

export function writePage(name, html) {
  mkdirSync('out/pages', { recursive: true })
  const file = path.resolve('out/pages', `${name}.html`)
  writeFileSync(file, html)
  return pathToFileURL(file).href
}

export async function withContext(engine, options, fn) {
  const dir = tempProfile()
  // the "chromium" channel is the full browser in new headless mode, not the headless shell
  const restored = engine === 'firefox-restored'
  const ctx = await pw[restored ? 'firefox' : engine].launchPersistentContext(dir, {
    ...(restored ? { firefoxUserPrefs: RESTORED } : {}),
    viewport: { width: 520, height: 400 }, ...(engine === 'chromium' ? { channel: 'chromium' } : {}), ...options })
  try { return await fn(ctx, ctx.pages()[0] ?? (await ctx.newPage())) } finally {
    await ctx.close()
    rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
  }
}

export const within = (ms, promise) => Promise.race([promise, sleep(ms).then(() => { throw new Error(`no answer in ${ms} ms`) })])
