// Opens a saved file from disk in an isolated browser and reports the load attempts that Chrome
// shows, which are not all of them: see the limits on `checkOffline`. Three signals cover each
// other: the sinkhole sees connections, the browser's network events see requests that never
// connect, and its policy issues name what the file's own policy blocked.
import { stat } from 'node:fs/promises'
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

function requestFindings(
  { requestId, request }: RequestSent,
  navigationLoaderId: string,
): Finding[] {
  // The request for the file itself carries the identifier of the navigation that asked for it.
  if (requestId === navigationLoaderId || EMBEDDED.test(request.url)) return []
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

function eventFindings({ method, params }: DevToolsEvent, navigationLoaderId: string): Finding[] {
  if (method === 'Network.requestWillBeSent')
    return requestFindings(params as RequestSent, navigationLoaderId)
  if (method === 'Audits.issueAdded') return policyFindings(params as IssueAdded)
  return []
}

/** Why the page of this session can no longer be watched, if the event says so. */
function pageFailure(
  { method, params, sessionId }: DevToolsEvent,
  pageSessionId: string,
): string | undefined {
  if (method === 'Inspector.targetCrashed' && sessionId === pageSessionId) return 'the page crashed'
  if (
    method === 'Target.detachedFromTarget' &&
    (params as { sessionId: string }).sessionId === pageSessionId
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
    // A signal outlives many of these waits, so each takes its listener away again.
    work.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort))
  })
}

/** Resolves once the count has stayed the same for the quiet time. */
async function fallQuiet(count: () => number, signal: AbortSignal): Promise<void> {
  let before: number
  do {
    before = count()
    // An abort also cancels the timer, and the signal's own reason is the one thrown.
    await unlessAborted(signal, sleep(QUIET_MS, undefined, { signal }))
  } while (count() !== before)
}

/**
 * Opens `url` in a new page of the browser and reports what the page asks for. `countConnections`
 * only helps to tell when the page has fallen quiet; reporting the connections is the caller's job.
 */
export async function watchPage(
  devTools: DevTools,
  url: string,
  countConnections: () => number,
): Promise<Finding[]> {
  const { targetId } = await devTools.send<{ targetId: string }>('Target.createTarget', {
    url: 'about:blank',
  })
  const { sessionId } = await devTools.send<{ sessionId: string }>('Target.attachToTarget', {
    targetId,
    flatten: true,
  })
  const pageLost = new AbortController()
  const watchingFailed = AbortSignal.any([devTools.closed, pageLost.signal])
  const events: DevToolsEvent[] = []
  const loaded = Promise.withResolvers<void>()
  let isFileRequested = false
  // Listening starts before the domains are enabled, so that no report of the page's loss is missed.
  devTools.listen((event) => {
    const failure = pageFailure(event, sessionId)
    if (failure) pageLost.abort(new Error(failure))
    events.push(event)
    // A load event from before the file was asked for belongs to the empty page.
    if (isFileRequested && event.method === 'Page.loadEventFired') loaded.resolve()
  })
  // A page that is lost may leave a command unanswered, so every wait for it ends with the loss.
  const sendToPage = <Result>(method: string, params: object = {}) =>
    unlessAborted(watchingFailed, devTools.send<Result>(method, params, sessionId))
  for (const domain of ['Inspector', 'Page', 'Network', 'Audits'])
    await sendToPage(`${domain}.enable`)
  isFileRequested = true
  const { loaderId, errorText } = await sendToPage<{ loaderId: string; errorText?: string }>(
    'Page.navigate',
    { url },
  )
  if (errorText) throw new Error(`could not open ${url}: ${errorText}`)
  await unlessAborted(watchingFailed, loaded.promise)
  await fallQuiet(() => events.length + countConnections(), watchingFailed)
  // A page that hangs without an event would otherwise pass: only an answer shows that it is alive.
  await sendToPage('Runtime.evaluate', { expression: '0' })
  return events.flatMap((event) => eventFindings(event, loaderId))
}

export interface CheckOptions {
  /**
   * How long the work with the browser may take, 60 seconds if left out; past it the check throws.
   * `withIsolatedChrome` says what happens outside this limit.
   */
  timeLimitMs?: number
  /** The folder that holds the browser's temporary profile. */
  tempRoot?: string
}

/**
 * Opens the saved file at `path` offline in headless Chrome and reports each connection and request
 * it attempts, and everything its content security policy blocks. The run ends after a quiet second
 * that follows the load event. Name lookups are not observed, and a load that waits for a click, a
 * scroll or a longer delay is not seen, so an empty list does not show that a file loads nothing.
 * Throws when `path` is not a regular file or cannot be opened, the browser or its page fails, or
 * the page does not load and fall quiet within the time limit. See `withIsolatedChrome` for what
 * that limit covers.
 */
export async function checkOffline(
  path: string,
  { timeLimitMs = TIME_LIMIT_MS, tempRoot }: CheckOptions = {},
): Promise<Finding[]> {
  const file = resolve(path)
  // Chrome would list a folder, load nothing, and so pass it.
  if (!(await stat(file)).isFile()) throw new Error(`${path} is not a regular file`)
  const url = pathToFileURL(file).href
  const sinkhole = await startSinkhole()
  try {
    const chromeOptions = { proxyPort: sinkhole.port, timeLimitMs, tempRoot }
    const seen = await withIsolatedChrome(chromeOptions, (devTools) =>
      watchPage(devTools, url, () => sinkhole.attempts().length),
    )
    const sinkholeFindings = sinkhole
      .attempts()
      .map((to) => browserFinding('sinkhole', `connection to ${to}`))
    return [...sinkholeFindings, ...seen]
  } finally {
    await sinkhole.close()
  }
}
