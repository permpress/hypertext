// Follows what Chrome runs outside the page's own process: frames in other processes and service
// workers. The page's session sees nothing of them, neither their loads nor their documents, so
// each is attached as a session of its own and set up like the page, before it runs anything.
import type { DevTools } from './chrome.ts'

/** The domains the page's session enables, which a frame in another process also needs. */
export const WATCHED_DOMAINS = ['Inspector', 'Page', 'Network', 'Audits', 'Debugger', 'Animation']

const AUTO_ATTACH = { autoAttach: true, waitForDebuggerOnStart: true, flatten: true }
// A service worker does not belong to a page, so it is attached from the browser, and only it.
const ATTACH_SERVICE_WORKERS = {
  ...AUTO_ATTACH,
  filter: [{ type: 'service_worker' }, { exclude: true }],
}
// What a worker has of the domains: its loads. Its pauses and animations are none of ours.
const WORKER_DOMAINS = ['Network']

/** A frame that runs in a process other than its parent's, and the session that watches it. */
export interface ChildFrame {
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
  /** Every frame in another process that has been attached so far, parents before children. */
  children: readonly ChildFrame[]
  /** Starts the following, for the frames of the page of this session and for service workers. */
  begin(): Promise<void>
  /**
   * Resolves once each attached frame is set up and has been let run. Throws when one could not be
   * set up, unless it went away meanwhile.
   */
  settled(): Promise<void>
}

/**
 * Attaches every frame in another process, those of frames in turn included, and sets it up as the
 * page is: its domains enabled and its pauses skipped. `watchingFailed` ends the waits.
 */
export function followFrames(devTools: DevTools, pageSessionId: string): FrameFollower {
  const children: ChildFrame[] = []
  const known = new Set([pageSessionId])
  const gone = new Set<string>()
  const preparing: Promise<void>[] = []
  const failures: unknown[] = []

  async function prepare(sessionId: string, isFrame: boolean): Promise<void> {
    const send = (method: string, params?: object) => devTools.send(method, params, sessionId)
    for (const domain of isFrame ? WATCHED_DOMAINS : WORKER_DOMAINS) await send(`${domain}.enable`)
    if (isFrame) {
      await send('Debugger.setSkipAllPauses', { skip: true })
      await send('Target.setAutoAttach', AUTO_ATTACH)
    }
    // The frame waited for this, so that nothing of it ran before it was watched.
    await send('Runtime.runIfWaitingForDebugger')
  }

  /** Whether the target is a service worker of the page's own origins, such as a served page's. */
  const isOurServiceWorker = ({ type, url }: TargetAttached['targetInfo']) =>
    type === 'service_worker' && /^https?:/.test(url)

  /** Whether the target is gone, which Chrome may say in a command's answer before in an event. */
  const wentAway = (sessionId: string, error: unknown): boolean =>
    gone.has(sessionId) || /navigated or closed|Session with given id not found/.test(`${error}`)

  devTools.listen(({ method, params, sessionId: parent }) => {
    if (method === 'Target.detachedFromTarget')
      gone.add((params as { sessionId: string }).sessionId)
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
      setUp.catch((error) => void (wentAway(sessionId, error) || failures.push(error))),
    )
  })

  return {
    children,
    async begin() {
      await devTools.send('Target.setAutoAttach', AUTO_ATTACH, pageSessionId)
      await devTools.send('Target.setAutoAttach', ATTACH_SERVICE_WORKERS)
    },
    async settled() {
      // Setting one frame up may attach the frames inside it, so the list can grow meanwhile.
      for (let done = 0; done < preparing.length; ) {
        const batch = preparing.slice(done)
        done += batch.length
        await Promise.all(batch)
      }
      if (failures.length > 0) throw failures[0]
    },
  }
}
