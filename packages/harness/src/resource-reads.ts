// Reads, through the debugging interface, the bytes of the images and fonts that a page loaded and the
// text of its style sheets, while the page is still open, as nothing can be asked of it after.
import { createHash } from 'node:crypto'
import type { DevToolsEvent } from './chrome.ts'
import { isTargetGoneError } from './frames.ts'

/** What Chrome files the requests that carry what a page shows under. */
const RESOURCE_TYPES = ['Image', 'Font'] as const
type ResourceType = (typeof RESOURCE_TYPES)[number]

export interface LoadedResource {
  /** The address that was asked for; for a `data:` address, the whole address. */
  url: string
  type: ResourceType
  /** The SHA-256 of the bytes that came, in hexadecimal. */
  hash: string
}

export interface StyleSheetText {
  text: string
  /** The address that a relative address in `text` is read against. */
  baseUrl: string
}

export interface ResourceReads {
  loads: LoadedResource[]
  styleSheets: StyleSheetText[]
}

/** Sends a command to the page or, with a session, to a frame in another process. */
type Send = <Result>(method: string, params?: object, sessionId?: string) => Promise<Result>

interface Request {
  url: string
  type: string
  sessionId: string
  requestId: string
  status: number
  isFinished: boolean
}

const keyOf = ({ sessionId = '', params }: DevToolsEvent): string =>
  `${sessionId}/${(params as { requestId: string }).requestId}`

/** The requests that the events report, with how each one went. */
function requestsOf(events: readonly DevToolsEvent[]): Request[] {
  const requests = new Map<string, Request>()
  for (const event of events) {
    const { method, params, sessionId = '' } = event
    if (method === 'Network.requestWillBeSent') {
      const { requestId, type, request } = params as {
        requestId: string
        type: string
        request: { url: string }
      }
      const status = 0
      requests.set(keyOf(event), {
        url: request.url,
        type,
        sessionId,
        requestId,
        status,
        isFinished: false,
      })
    }
    const request = requests.get(keyOf(event))
    if (!request) continue
    if (method === 'Network.responseReceived')
      request.status = (params as { response: { status: number } }).response.status
    if (method === 'Network.loadingFinished') request.isFinished = true
  }
  return [...requests.values()]
}

const isResourceType = (type: string): type is ResourceType =>
  (RESOURCE_TYPES as readonly string[]).includes(type)

async function readLoads(events: readonly DevToolsEvent[], send: Send): Promise<LoadedResource[]> {
  const loads: LoadedResource[] = []
  for (const { url, type, sessionId, requestId, status, isFinished } of requestsOf(events)) {
    // An error page is no image or font, and a load that did not finish has no body.
    if (!isResourceType(type) || !isFinished || status >= 400) continue
    const answer = await send<{ body: string; base64Encoded: boolean }>(
      'Network.getResponseBody',
      { requestId },
      sessionId,
    ).catch((error: unknown) => {
      throw new Error(`could not read the body of ${url.slice(0, 80)}: ${error}`)
    })
    const bytes = Buffer.from(answer.body, answer.base64Encoded ? 'base64' : 'utf8')
    loads.push({ url, type, hash: createHash('sha256').update(bytes).digest('hex') })
  }
  return loads
}

interface SheetAdded {
  header: { styleSheetId: string; origin: string; sourceURL: string }
}

async function readStyleSheets(
  events: readonly DevToolsEvent[],
  send: Send,
): Promise<StyleSheetText[]> {
  const sheets: StyleSheetText[] = []
  for (const { method, params, sessionId } of events) {
    if (method !== 'CSS.styleSheetAdded') continue
    const { styleSheetId, origin, sourceURL } = (params as SheetAdded).header
    // Chrome's own sheets, and the ones that tools add, are no part of the page.
    if (origin !== 'regular') continue
    try {
      const { text } = await send<{ text: string }>(
        'CSS.getStyleSheetText',
        { styleSheetId },
        sessionId,
      )
      sheets.push({ text, baseUrl: sourceURL })
    } catch (error) {
      // A sheet that the page removed after it added it is no longer part of the page.
      if (!isTargetGoneError(error) && !`${error}`.includes('No style sheet')) throw error
    }
  }
  return sheets
}

/** Reads the loaded images and fonts and the style sheets that the events of a page report. */
export async function readResourceBodies(
  events: readonly DevToolsEvent[],
  send: Send,
): Promise<ResourceReads> {
  return { loads: await readLoads(events, send), styleSheets: await readStyleSheets(events, send) }
}
