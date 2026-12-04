// Follows what Chrome runs outside the page's own process: frames in other processes and service
// workers. The page's session sees nothing of them, neither their loads nor their documents, so
// each is attached as a session of its own and set up like the page, before it runs anything.
import type { DevTools } from './chrome.ts'

/** The domains the page's session enables, which a frame in another process also needs. */
export const WATCHED_DOMAINS = ['Inspector', 'Page', 'Network', 'Audits', 'Debugger', 'Animation']

const AUTO_ATTACH = { autoAttach: true, waitForDebuggerOnStart: true, flatten: true }
// A service worker does not belong to a page, so it is attached from the browser, and only it.
// The filter says: service workers, and nothing else.
const ATTACH_SERVICE_WORKERS = {
  ...AUTO_ATTACH,
  filter: [{ type: 'service_worker' }, { exclude: true }],
}
// What a worker has of the domains: its loads. Its pauses and animations are none of ours.
const WORKER_DOMAINS = ['Network']

/** A frame that runs in a process other than its parent's, and the session that watches it. */
interface ChildFrame {
  sessionId: string
  parentSessionId: string
  /** The frame's own identifier, which the parent knows it by. */
  frameId: string
}

interface TargetAttached {
  sessionId: string
  targetInfo: { targetId: string; type: string; url: string }
}

export interface FrameFollower {
  /** Each frame in another process that is attached now, parents before children. */
  children(): ChildFrame[]
  /** How many frames in other processes have been attached in all, those gone again included. */
  attachedCount(): number
  /** Starts the following, for the frames of the page of this session and for service workers. */
  begin(): Promise<void>
  /**
   * Resolves once each attached frame is set up and has been let run. Throws when one could not be
   * set up, unless it went away meanwhile.
   */
  settled(): Promise<void>
  /** Whether the session of a frame has been detached. */
  isGone(sessionId: string): boolean
}

/**
 * Attaches every frame in another process, those of frames in turn included, and sets it up as the
 * page is: its domains, and `extraDomains`, enabled and its pauses skipped. It ends none of its own waits; the caller
 * races `settled()` against the loss of the page.
 */
/** Whether the error says that the frame or its session is gone, which Chrome says in answers. */
export const isTargetGoneError = (error: unknown): boolean =>
  /navigated or closed|Session with given id not found|Frame with the given id was not found/.test(
    `${error}`,
  )

export function followFrames(
  devTools: DevTools,
  pageSessionId: string,
  extraDomains: readonly string[] = [],
): FrameFollower {
  const children: ChildFrame[] = []
  const known = new Set([pageSessionId])
  const goneSessions = new Set<string>()
  const preparing: Promise<void>[] = []
  const failures: unknown[] = []

  async function prepare(sessionId: string, isFrame: boolean): Promise<void> {
    const send = (method: string, params?: object) => devTools.send(method, params, sessionId)
    for (const domain of isFrame ? [...WATCHED_DOMAINS, ...extraDomains] : WORKER_DOMAINS)
      await send(`${domain}.enable`)
    if (isFrame) {
      await send('Debugger.setSkipAllPauses', { skip: true })
      await send('Target.setAutoAttach', AUTO_ATTACH)
    }
    // The frame waited for this, so that nothing of it ran before it was watched.
    await send('Runtime.runIfWaitingForDebugger')
  }

  /** Whether the target is a service worker served over http or https, not one of Chrome's own. */
  const isOurServiceWorker = ({ type, url }: TargetAttached['targetInfo']) =>
    type === 'service_worker' && /^https?:/.test(url)

  /** Whether the target is gone, which Chrome may say in a command's answer before in an event. */
  const goneSession = (sessionId: string, error: unknown): boolean =>
    goneSessions.has(sessionId) ||
    /navigated or closed|Session with given id not found/.test(`${error}`)

  devTools.listen(({ method, params, sessionId: parent }) => {
    if (method === 'Target.detachedFromTarget')
      goneSessions.add((params as { sessionId: string }).sessionId)
    if (method !== 'Target.attachedToTarget') return
    const { sessionId, targetInfo } = params as TargetAttached
    const isFrame = targetInfo.type === 'iframe' && parent !== undefined && known.has(parent)
    // The extensions that Chrome carries have service workers too, which are not ours to watch.
    const isWorker = parent === undefined && isOurServiceWorker(targetInfo)
    if (!isFrame && !isWorker) {
      // Anything else that is attached, such as a service worker that the page's own session also
      // reaches, would wait for a debugger that never comes.
      void devTools.send('Runtime.runIfWaitingForDebugger', {}, sessionId).catch(() => {})
      return
    }
    known.add(sessionId)
    if (isFrame) children.push({ sessionId, parentSessionId: parent, frameId: targetInfo.targetId })
    // A target that went away before it was set up has nothing left to watch.
    const setUp = prepare(sessionId, isFrame)
    preparing.push(
      setUp.catch((error) => {
        // A service worker may stop on its own when idle, and Chrome words that in several ways, so
        // only a frame, which the page's text depends on, fails the read for a setup that failed.
        if (isFrame && !goneSession(sessionId, error)) failures.push(error)
      }),
    )
  })

  return {
    children: () => children.filter(({ sessionId }) => !goneSessions.has(sessionId)),
    attachedCount: () => children.length,
    isGone: (sessionId) => goneSessions.has(sessionId),
    async begin() {
      await devTools.send('Target.setAutoAttach', AUTO_ATTACH, pageSessionId)
      await devTools.send('Target.setAutoAttach', ATTACH_SERVICE_WORKERS)
    },
    async settled() {
      // Setting one frame up may attach the frames inside it, so the list can grow meanwhile.
      let done = 0
      while (done < preparing.length) {
        const batch = preparing.slice(done)
        done += batch.length
        await Promise.all(batch)
      }
      if (failures.length > 0) throw failures[0]
    },
  }
}
