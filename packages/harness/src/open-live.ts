// Opens a live page for the reference that a saved file is compared with, in a browser that reaches
// the local servers the caller names and nothing else.
import type { DevToolsEvent } from './chrome.ts'
import { type PageReport, type Snapshot, watchIsolated } from './open-offline.ts'
import { shortAddress } from './scan.ts'

/** The parts read here of the events that report a load. */
interface RequestSent {
  requestId: string
  request: { url: string }
}
interface ResponseSeen {
  type: string
  response: { url: string; status: number }
}
interface LoadingFailed {
  requestId: string
  type: string
  errorText: string
  blockedReason?: string
  canceled?: boolean
}

interface FailedLoad {
  url: string
  /** What Chrome files the request under, such as "Image". */
  type: string
  outcome: string
}

/** Each load that answered with an error status, or failed and was not cancelled. */
function failedLoads(events: readonly DevToolsEvent[]): FailedLoad[] {
  const addresses = new Map<string, string>()
  const failed: FailedLoad[] = []
  for (const { method, params } of events) {
    if (method === 'Network.requestWillBeSent') {
      const { requestId, request } = params as RequestSent
      addresses.set(requestId, request.url)
    } else if (method === 'Network.responseReceived') {
      const { type, response } = params as ResponseSeen
      if (response.status >= 400)
        failed.push({ url: response.url, type, outcome: `${response.status}` })
    } else if (method === 'Network.loadingFailed') {
      const { requestId, type, errorText, blockedReason, canceled } = params as LoadingFailed
      const outcome = blockedReason ? `blocked (${blockedReason})` : errorText
      const url = addresses.get(requestId) ?? 'an unknown address'
      if (!canceled) failed.push({ url, type, outcome })
    }
  }
  return failed
}

/** Whether the page has a "link" element that names an icon. */
function namesIcon({ documents, strings }: Snapshot): boolean {
  // An index of -1 stands for no string.
  const text = (index = -1) => strings[index] ?? ''
  return documents.some(({ nodes }) =>
    nodes.nodeName.some((name, node) => {
      const attributes = nodes.attributes[node] ?? []
      const rel = attributes.findIndex((index, at) => at % 2 === 0 && text(index) === 'rel')
      const kinds =
        rel < 0
          ? []
          : text(attributes[rel + 1])
              .toLowerCase()
              .split(/\s+/)
      return text(name) === 'LINK' && kinds.includes('icon')
    }),
  )
}

/**
 * Whether this is the icon that Chrome asks for on its own account, of a page that names none. A
 * server without one answers 404, and the page is no less whole.
 */
function isChromesOwnIcon({ url, type }: FailedLoad, pageUrl: string, snapshot: Snapshot): boolean {
  // Chrome files that request under "Other"; an image or a fetch of the same address is the page's.
  return type === 'Other' && url === new URL('/favicon.ico', pageUrl).href && !namesIcon(snapshot)
}

export interface LiveOptions {
  /** The folder that holds the browser's temporary profile. */
  tempRoot?: string
}

/**
 * Opens the page at `url` in an isolated browser and reports what `watchPage` saw once the page
 * had loaded and fallen quiet. The browser can reach `localOrigins`, which `startSinkhole`
 * describes, and nothing else.
 *
 * Throws when the page is not whole: it asks for anything else, another document takes its place,
 * a load answers with an error status or fails without being cancelled, or its content security
 * policy blocks something. A connection that has not yet said where it goes when the browser is
 * stopped counts as asking for something else, as nothing shows that it was not. What a frame in
 * another process loads goes unnoticed unless the connection is refused. Also throws when the
 * browser or the page fails or takes more than 60 seconds.
 */
export async function openLivePage(
  url: string,
  localOrigins: readonly string[],
  { tempRoot }: LiveOptions = {},
): Promise<PageReport> {
  const events: DevToolsEvent[] = []
  const listen = (event: DevToolsEvent) => events.push(event)
  const { page, refused } = await watchIsolated(url, { localOrigins, tempRoot, listen })
  if (refused.length > 0)
    throw new Error(`${url} asked for more than the local origins: ${refused.join(', ')}`)
  if (page.replacedBy !== undefined)
    throw new Error(`${url} was replaced by ${shortAddress(page.replacedBy)}`)
  const lost = failedLoads(events)
    .filter((load) => !isChromesOwnIcon(load, url, page.snapshot))
    .map((load) => `${load.outcome} for ${shortAddress(load.url)}`)
  const blocked = page.findings
    .filter(({ where }) => where === 'content security policy')
    .map(({ detail }) => detail)
  if (lost.length + blocked.length > 0)
    throw new Error(`${url} got ${[...lost, ...blocked].join(', ')}`)
  return page
}
