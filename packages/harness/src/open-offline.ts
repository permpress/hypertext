// Opens a saved file from disk in an isolated browser and reports every attempt to load something.
// Three signals cover each other: the sinkhole sees connections, the browser's network events see
// requests that never connect, and its policy issues name what the file's own policy blocked.
import { resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'
import { type DevTools, type DevToolsEvent, withIsolatedChrome } from './chrome.ts'
import { type Finding, type FindingKind, shortAddress } from './scan.ts'
import { startSinkhole } from './sinkhole.ts'

// After the load event, the run goes on until this long has passed with nothing new.
const QUIET_MS = 1000
// A first start of Chrome on a busy machine has taken 17 seconds.
const TIME_LIMIT_MS = 60_000
// Requests for these load nothing from outside the file.
const EMBEDDED = /^(data|about):/

interface RequestSent {
  requestId: string
  request: { url: string }
}

interface IssueAdded {
  issue: { details: { contentSecurityPolicyIssueDetails?: PolicyIssue } }
}

interface PolicyIssue {
  violatedDirective: string
  /** Absent when the policy blocked something written in the file itself, such as a script. */
  blockedURL?: string
}

/** The three signals of the browser run, as a finding names them. */
export type BrowserSignal = 'sinkhole' | 'browser request' | 'content security policy'

const browserFinding = (
  where: BrowserSignal,
  detail: string,
  kind: FindingKind = 'load',
): Finding => ({ kind, where, detail })

function requestFindings({ requestId, request }: RequestSent, navigation: string): Finding[] {
  // The request for the file itself carries the identifier of the navigation that asked for it.
  if (requestId === navigation || EMBEDDED.test(request.url)) return []
  return [browserFinding('browser request', `requested ${shortAddress(request.url)}`)]
}

function policyFindings({ issue }: IssueAdded): Finding[] {
  const policy = issue.details.contentSecurityPolicyIssueDetails
  if (!policy) return []
  const { violatedDirective, blockedURL } = policy
  const blocked = blockedURL ? shortAddress(blockedURL) : 'something in the file'
  const kind = violatedDirective.startsWith('script') ? 'script' : 'load'
  return [
    browserFinding('content security policy', `${violatedDirective} blocked ${blocked}`, kind),
  ]
}

function eventFindings({ method, params }: DevToolsEvent, navigation: string): Finding[] {
  if (method === 'Network.requestWillBeSent')
    return requestFindings(params as RequestSent, navigation)
  if (method === 'Audits.issueAdded') return policyFindings(params as IssueAdded)
  return []
}

/** Why the page of this session can no longer be watched, if the event says so. */
function pageFailure(
  { method, params, sessionId }: DevToolsEvent,
  page: string,
): string | undefined {
  if (method === 'Inspector.targetCrashed' && sessionId === page) return 'the page crashed'
  if (
    method === 'Target.detachedFromTarget' &&
    (params as { sessionId: string }).sessionId === page
  )
    return 'the page went away'
  return undefined
}

/** Settles as `work` does, unless the signal aborts first; then it rejects with the reason. */
function unlessAborted<T>(signal: AbortSignal, work: Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason)
    if (signal.aborted) abort()
    signal.addEventListener('abort', abort, { once: true })
    work.then(resolve, reject)
  })
}

/** Resolves once the count has stayed the same for the quiet time. */
async function fallQuiet(count: () => number, signal: AbortSignal): Promise<void> {
  let before: number
  do {
    before = count()
    await sleep(QUIET_MS, undefined, { signal }).catch(() => signal.throwIfAborted())
  } while (count() !== before)
}

/** Opens `url` in a new page of the browser and reports what the page asks for. */
export async function watchPage(
  devTools: DevTools,
  url: string,
  connections: () => number,
): Promise<Finding[]> {
  const { targetId } = await devTools.send<{ targetId: string }>('Target.createTarget', {
    url: 'about:blank',
  })
  const { sessionId } = await devTools.send<{ sessionId: string }>('Target.attachToTarget', {
    targetId,
    flatten: true,
  })
  for (const domain of ['Inspector', 'Page', 'Network', 'Audits'])
    await devTools.send(`${domain}.enable`, {}, sessionId)
  const page = new AbortController()
  const ended = AbortSignal.any([devTools.closed, page.signal])
  const events: DevToolsEvent[] = []
  const loaded = new Promise<void>((done) => {
    devTools.listen((event) => {
      const failure = pageFailure(event, sessionId)
      if (failure) page.abort(new Error(failure))
      events.push(event)
      if (event.method === 'Page.loadEventFired') done()
    })
  })
  const { loaderId, errorText } = await devTools.send<{ loaderId: string; errorText?: string }>(
    'Page.navigate',
    { url },
    sessionId,
  )
  if (errorText) throw new Error(`could not open ${url}: ${errorText}`)
  await unlessAborted(ended, loaded)
  await fallQuiet(() => events.length + connections(), ended)
  // A page that hangs without an event would otherwise pass: only an answer shows that it is alive.
  await unlessAborted(ended, devTools.send('Runtime.evaluate', { expression: '0' }, sessionId))
  return events.flatMap((event) => eventFindings(event, loaderId))
}

export interface CheckOptions {
  timeLimitMs?: number
  /** The folder that holds the browser's temporary profile. */
  tempRoot?: string
}

/**
 * Opens the saved file at `path` offline in headless Chrome and reports each connection and request
 * it attempts, and everything its content security policy blocks. The run ends after a quiet second
 * that follows the load event. Name lookups are not observed, and a load that waits for a click, a
 * scroll or a longer delay is not seen, so an empty list does not show that a file loads nothing.
 * Throws when the file cannot be opened, the browser or its page fails, or the page does not load
 * and fall quiet within the time limit. See `withIsolatedChrome` for what that limit covers.
 */
export async function checkOffline(
  path: string,
  { timeLimitMs = TIME_LIMIT_MS, tempRoot }: CheckOptions = {},
): Promise<Finding[]> {
  const url = pathToFileURL(resolve(path)).href
  const sinkhole = await startSinkhole()
  try {
    const browser = { proxyPort: sinkhole.port, timeLimitMs, tempRoot }
    const seen = await withIsolatedChrome(browser, (devTools) =>
      watchPage(devTools, url, () => sinkhole.attempts().length),
    )
    const connections = sinkhole
      .attempts()
      .map((to) => browserFinding('sinkhole', `connection to ${to}`))
    return [...connections, ...seen]
  } finally {
    await sinkhole.close()
  }
}
