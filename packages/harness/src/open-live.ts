// Opens a live page for the reference that a saved file is compared with, in a browser that reaches
// the local servers the caller names and nothing else.
import type { DevToolsEvent } from './chrome.ts'
import { type PageReport, type Snapshot, watchIsolated } from './open-offline.ts'
import { shortAddress } from './scan.ts'

/** The parts read here of the events that report a load. */
interface LoadAsked {
  requestId: string
  request: { url: string }
}
interface LoadAnswered {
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
      const { requestId, request } = params as LoadAsked
      addresses.set(requestId, request.url)
    } else if (method === 'Network.responseReceived') {
      const { type, response } = params as LoadAnswered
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

/**
 * The value of the attribute `name` among a node's `namesAndValues`, which a snapshot lists in
 * turn, a name and then its value; empty when the node has no such attribute.
 */
function attributeValue(
  namesAndValues: readonly number[],
  name: string,
  text: (index: number | undefined) => string,
): string {
  for (let nameAt = 0; nameAt < namesAndValues.length; nameAt += 2)
    if (text(namesAndValues[nameAt]) === name) return text(namesAndValues[nameAt + 1])
  return ''
}

/** Whether the page has a "link" element that names an icon. */
function namesIcon({ documents, strings }: Snapshot): boolean {
  // An index of -1 stands for no string.
  const text = (index = -1) => strings[index] ?? ''
  return documents.some(({ nodes }) =>
    nodes.nodeName.some((elementName, node) => {
      if (text(elementName) !== 'LINK') return false
      const rel = attributeValue(nodes.attributes[node] ?? [], 'rel', text)
      return rel.toLowerCase().split(/\s+/).includes('icon')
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
 * had loaded and fallen quiet. The browser can reach `localOrigins` and nothing else; each is an
 * http or https origin of "127.0.0.1" or "localhost", with a port other than the scheme's own.
 *
 * The report's `findings` are what `watchPage` notes of any page, such as each request and each
 * script. Of a live page they are a record of what it did; only a policy block among them fails it.
 *
 * Throws when the page is not whole: it asks for anything else, another document takes its place,
 * a load answers with an error status or fails without being cancelled, or its content security
 * policy blocks something. A connection that has not yet said where it goes when the browser is
 * stopped counts as asking for something else, as nothing shows that it was not. What a frame in
 * another process loads goes unnoticed unless the connection is refused. Also throws for an origin
 * that breaks the rule above, when the browser or the page fails, and past the time limit that
 * `watchIsolated` sets.
 */
export async function openLivePage(
  url: string,
  localOrigins: readonly string[],
  { tempRoot }: LiveOptions = {},
): Promise<PageReport> {
  const events: DevToolsEvent[] = []
  const listen = (event: DevToolsEvent) => events.push(event)
  const { page, notPassedOn } = await watchIsolated(url, { localOrigins, tempRoot, listen })
  if (notPassedOn.length > 0)
    throw new Error(`${url} asked for more than the local origins: ${notPassedOn.join(', ')}`)
  if (page.replacedBy !== undefined)
    throw new Error(`${url} was replaced by ${shortAddress(page.replacedBy)}`)
  const failures = failedLoads(events)
    .filter((load) => !isChromesOwnIcon(load, url, page.snapshot))
    .map((load) => `${load.outcome} for ${shortAddress(load.url)}`)
  const policyBlocks = page.findings
    .filter(({ where }) => where === 'content security policy')
    .map(({ detail }) => detail)
  if (failures.length + policyBlocks.length > 0)
    throw new Error(`${url} got ${[...failures, ...policyBlocks].join(', ')}`)
  return page
}
