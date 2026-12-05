// Runs JavaScript in the isolated Chrome that the offline checks use: one browser, one page, many
// evaluations. The browser sits behind the sinkhole, so a page that asks for anything beyond the
// local origins it was given makes the session fail.
import { parseTree, verifyWith } from '@packmein/browser'
import type { TreeDocument, Verifier } from '@packmein/core'
import { type DevTools, withCleanUp, withIsolatedChrome } from './chrome.ts'
import { attachNewPage, pageFailure, TIME_LIMIT_MS } from './open-offline.ts'
import { fallQuiet, unlessAborted } from './quiet.ts'
import { type Sinkhole, startSinkhole } from './sinkhole.ts'

export interface InChromeOptions {
  /** The page to open before the first evaluation; an empty page if left out. */
  url?: string
  /** The local servers the browser may reach, as `startSinkhole` takes them; none if left out. */
  localOrigins?: readonly string[]
  /** The folder that holds the browser's temporary profile. */
  tempRoot?: string
  /** How long the whole session may last, from the browser's start to its end; `TIME_LIMIT_MS` if left out. */
  timeLimitMs?: number
}

export interface ChromeSession {
  /** Evaluates one expression in the page. Rejects with the page's message when it throws. */
  evaluate(expression: string): Promise<unknown>
  /**
   * Ends the session and removes the browser and its profile. Rejects when the page asked for
   * anything beyond the local origins, or when the session failed earlier.
   */
  close(): Promise<void>
}

interface Evaluated {
  result: { value?: unknown }
  exceptionDetails?: { text: string; exception?: { description?: string } }
}

function refusedConnections(sinkhole: Sinkhole): Error | undefined {
  const refused = sinkhole.notPassedOn()
  if (refused.length === 0) return undefined
  return new Error(`the page asked for more than the local origins: ${refused.join(', ')}`)
}

/** Opens `url` in the page, and waits for its load event and for a quiet second after it. */
async function navigate(
  devTools: DevTools,
  sessionId: string,
  sinkhole: Sinkhole,
  url: string,
  lost: AbortSignal,
): Promise<void> {
  let heard = 0
  const loaded = Promise.withResolvers<void>()
  let isNavigating = false
  devTools.listen((event) => {
    heard += 1
    const isLoad = event.method === 'Page.loadEventFired' && event.sessionId === sessionId
    if (isNavigating && isLoad) loaded.resolve()
  })
  isNavigating = true
  const { errorText } = await unlessAborted(
    lost,
    devTools.send<{ errorText?: string }>('Page.navigate', { url }, sessionId),
  )
  if (errorText) throw new Error(`could not open ${url}: ${errorText}`)
  await unlessAborted(lost, loaded.promise)
  await fallQuiet(() => heard + sinkhole.arrivals(), lost)
}

async function evaluateIn(
  devTools: DevTools,
  sessionId: string,
  lost: AbortSignal,
  expression: string,
): Promise<unknown> {
  const answer = await unlessAborted(
    lost,
    devTools.send<Evaluated>(
      'Runtime.evaluate',
      { expression, awaitPromise: true, returnByValue: true },
      sessionId,
    ),
  )
  const { exceptionDetails } = answer
  if (exceptionDetails) {
    throw new Error(
      `the page threw: ${exceptionDetails.exception?.description ?? exceptionDetails.text}`,
    )
  }
  return answer.result.value
}

/**
 * One sealed Chrome, one page, many evaluations; the caller closes it. The time limit covers the
 * whole session, and a page that crashes or goes away fails each evaluation that waits.
 */
export async function openChromeSession(options: InChromeOptions = {}): Promise<ChromeSession> {
  const { url = 'about:blank', localOrigins, tempRoot, timeLimitMs = TIME_LIMIT_MS } = options
  const sinkhole = await startSinkhole(localOrigins)
  const ready = Promise.withResolvers<ChromeSession>()
  const closing = Promise.withResolvers<void>()
  const chromeOptions = { proxyPort: sinkhole.port, timeLimitMs, tempRoot }
  const ended = withIsolatedChrome(chromeOptions, async (devTools) => {
    const sessionId = await attachNewPage(devTools)
    const pageLost = new AbortController()
    const lost = AbortSignal.any([devTools.closed, pageLost.signal])
    devTools.listen((event) => {
      const failure = pageFailure(event, sessionId)
      if (failure) pageLost.abort(new Error(failure))
    })
    await unlessAborted(lost, devTools.send('Page.enable', {}, sessionId))
    if (url !== 'about:blank') await navigate(devTools, sessionId, sinkhole, url, lost)
    const refusedAtOpen = refusedConnections(sinkhole)
    if (refusedAtOpen) throw refusedAtOpen
    ready.resolve({
      evaluate: (expression) => evaluateIn(devTools, sessionId, lost, expression),
      close: async () => {
        closing.resolve()
        await ended
      },
    })
    await unlessAborted(lost, closing.promise)
    const refusedLater = refusedConnections(sinkhole)
    if (refusedLater) throw refusedLater
  }).finally(() => sinkhole.close())
  // Nothing else waits on `ended` until the caller closes, and a failure then must not go unhandled.
  ended.catch(ready.reject)
  return ready.promise
}

/** Opens a session, evaluates each expression in order, closes. */
export async function evaluateInChrome(
  expressions: readonly string[],
  options: InChromeOptions = {},
): Promise<unknown[]> {
  const session = await openChromeSession(options)
  return withCleanUp(
    async () => {
      const results: unknown[] = []
      for (const expression of expressions) results.push(await session.evaluate(expression))
      return results
    },
    () => session.close(),
  )
}

/**
 * A `Verifier` that decodes in Node, parses in the session's Chrome with `parseTree` and judges in
 * Node with `matchTrees`. Each verdict is independent: the parse runs in a new `DOMParser`
 * document and keeps nothing.
 */
export function chromeVerify(session: ChromeSession): Verifier {
  return verifyWith(
    // `matchTrees` throws on a tree of the wrong shape, so a page cannot turn a cast into a pass.
    (text, depthLimit) =>
      session.evaluate(
        `(${parseTree})(${JSON.stringify(text)}, ${depthLimit})`,
      ) as Promise<TreeDocument>,
  )
}
