// Opens a saved file from disk in an isolated browser and reports every attempt to load something.
// Three signals cover each other: the sinkhole sees connections, the browser's network events see
// requests that never connect, and its policy issues name what the file's own policy blocked.
import { resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'
import { type DevTools, type DevToolsEvent, withIsolatedChrome } from './chrome.ts'
import { type Finding, shortAddress } from './scan.ts'
import { startSinkhole } from './sinkhole.ts'

// What a file starts after its load event, such as a refresh without delay, gets this long.
const SETTLE_MS = 1000
const TIME_LIMIT_MS = 20_000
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
  /** Absent when the policy blocked something written in the file itself. */
  blockedURL?: string
}

/** The three signals of the browser run, as a finding names them. */
export type BrowserSignal = 'sinkhole' | 'browser request' | 'content security policy'

const loadFinding = (where: BrowserSignal, detail: string): Finding => ({
  kind: 'load',
  where,
  detail,
})

function requestFindings({ requestId, request }: RequestSent, navigation: string): Finding[] {
  // The request for the file itself carries the identifier of the navigation that asked for it.
  if (requestId === navigation || EMBEDDED.test(request.url)) return []
  return [loadFinding('browser request', `requested ${shortAddress(request.url)}`)]
}

function policyFindings({ issue }: IssueAdded): Finding[] {
  const policy = issue.details.contentSecurityPolicyIssueDetails
  if (!policy?.blockedURL || EMBEDDED.test(policy.blockedURL)) return []
  const detail = `${policy.violatedDirective} blocked ${shortAddress(policy.blockedURL)}`
  return [loadFinding('content security policy', detail)]
}

function eventFindings({ method, params }: DevToolsEvent, navigation: string): Finding[] {
  if (method === 'Network.requestWillBeSent')
    return requestFindings(params as RequestSent, navigation)
  if (method === 'Audits.issueAdded') return policyFindings(params as IssueAdded)
  return []
}

async function watchPage(devTools: DevTools, url: string): Promise<Finding[]> {
  const { targetId } = await devTools.send<{ targetId: string }>('Target.createTarget', {
    url: 'about:blank',
  })
  const { sessionId } = await devTools.send<{ sessionId: string }>('Target.attachToTarget', {
    targetId,
    flatten: true,
  })
  for (const domain of ['Page', 'Network', 'Audits'])
    await devTools.send(`${domain}.enable`, {}, sessionId)
  const events: DevToolsEvent[] = []
  const loaded = new Promise<void>((done) => {
    devTools.listen((event) => {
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
  await loaded
  await sleep(SETTLE_MS)
  return events.flatMap((event) => eventFindings(event, loaderId))
}

export interface CheckOptions {
  timeLimitMs?: number
  /** The folder that holds the browser's temporary profile. */
  tempRoot?: string
}

/**
 * Opens the saved file at `path` offline in headless Chrome and reports each connection, request
 * and policy-blocked load it attempts. Name lookups are not observed, and a load that waits for a
 * click, a scroll or a delay is not seen, so an empty list does not show that a file loads nothing.
 * Throws when the browser cannot open the file or does not finish within the time limit.
 */
export async function checkOffline(
  path: string,
  { timeLimitMs = TIME_LIMIT_MS, tempRoot }: CheckOptions = {},
): Promise<Finding[]> {
  const url = pathToFileURL(resolve(path)).href
  const sinkhole = await startSinkhole()
  try {
    const browser = { proxyPort: sinkhole.port, timeLimitMs, tempRoot }
    const seen = await withIsolatedChrome(browser, (devTools) => watchPage(devTools, url))
    const connections = sinkhole
      .attempts()
      .map((to) => loadFinding('sinkhole', `connection to ${to}`))
    return [...connections, ...seen]
  } finally {
    await sinkhole.close()
  }
}
