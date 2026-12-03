// Opens a live page for the reference that a saved file is compared with, in a browser that reaches
// the local servers the caller names and nothing else.
import { type DevToolsEvent, withIsolatedChrome } from './chrome.ts'
import { type PageReport, watchPage } from './open-offline.ts'
import { shortAddress } from './scan.ts'
import { startSinkhole } from './sinkhole.ts'

const TIME_LIMIT_MS = 60_000

interface ResponseSeen {
  response: { url: string; status: number }
}

/** What an event says failed to load, if it says so. */
function failedLoads({ method, params }: DevToolsEvent): string[] {
  if (method !== 'Network.responseReceived') return []
  const { url, status } = (params as ResponseSeen).response
  // Chrome asks for an icon of its own accord, and a server without one answers 404.
  if (status < 400 || new URL(url).pathname === '/favicon.ico') return []
  return [`${status} for ${shortAddress(url)}`]
}

export interface LiveOptions {
  /** The folder that holds the browser's temporary profile. */
  tempRoot?: string
}

/**
 * Opens the page at `url` in an isolated browser and reports what `watchPage` saw once the page
 * had loaded and fallen quiet. The browser can reach `localOrigins`, each a "127.0.0.1" or
 * "localhost" address with a port, and nothing else. Throws when the page asks for anything else or
 * a load it sees answers with an error status, as the page is then not whole, and when the browser
 * or the page fails or takes more than 60 seconds.
 */
export async function openLivePage(
  url: string,
  localOrigins: readonly string[],
  { tempRoot }: LiveOptions = {},
): Promise<PageReport> {
  const sinkhole = await startSinkhole(localOrigins)
  try {
    const chromeOptions = { proxyPort: sinkhole.port, timeLimitMs: TIME_LIMIT_MS, tempRoot }
    const failed: string[] = []
    const report = await withIsolatedChrome(chromeOptions, (devTools) => {
      devTools.listen((event) => failed.push(...failedLoads(event)))
      return watchPage(devTools, url, () => sinkhole.attempts().length)
    })
    const refused = sinkhole.attempts()
    if (refused.length > 0)
      throw new Error(`${url} asked for more than the local origins: ${refused.join(', ')}`)
    if (failed.length > 0) throw new Error(`${url} got ${failed.join(', ')}`)
    return report
  } finally {
    await sinkhole.close()
  }
}
