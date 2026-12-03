// One tab with every frame and worker auto-attached, and a log of its requests.
import { sleep } from './cdp.mjs'

export async function openTab(browser, opts = {}) {
  const { cdp } = browser
  const { javascript = true, network = {}, durable, cookieHook, eager, contextId, serviceWorkers } = opts
  const sessions = new Map() // sessionId -> {type, url, targetId}
  const requests = [] // one per hop
  const live = new Map() // sessionId:requestId -> current hop
  const byId = new Map() // requestId -> current hop, for requests that change session
  const work = new Set()
  const setupErrors = []
  let lastActivity = Date.now()
  let loaded = false

  const track = (p) => { work.add(p); p.finally(() => work.delete(p)) }

  async function setup(sessionId, info, waiting) {
    sessions.set(sessionId, { type: info.type, url: info.url, targetId: info.targetId })
    const send = (m, p) => cdp.send(m, p, sessionId)
    const note = (m) => (e) => setupErrors.push(`${info.type} ${m}: ${e.message}`)
    const todo = []
    const q = (m, p) => todo.push(send(m, p).catch(note(m)))
    const framed = info.type === 'page' || info.type === 'iframe'
    q('Network.enable', network)
    if (durable) q('Network.configureDurableMessages', durable)
    if (framed) {
      q('Page.enable')
      if (!javascript) q('Emulation.setScriptExecutionDisabled', { value: true })
    }
    if (cookieHook) todo.push(cookieHook(send, info.type).catch(note('cookieHook')))
    if (info.type !== 'service_worker') {
      q('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true })
    }
    if (waiting) q('Runtime.runIfWaitingForDebugger')
    await Promise.all(todo)
  }

  cdp.on((method, p, sessionId) => {
    if (method === 'Target.attachedToTarget') {
      if (sessionId ? sessions.has(sessionId) : p.targetInfo.type === 'service_worker') {
        track(setup(p.sessionId, p.targetInfo, p.waitingForDebugger))
      }
      return
    }
    if (!sessions.has(sessionId)) return
    if (method === 'Fetch.requestPaused') return opts.onPaused?.(p, (m, a) => cdp.send(m, a, sessionId))
    if (method === 'Page.loadEventFired' && sessions.get(sessionId).type === 'page') loaded = true
    if (!method.startsWith('Network.')) return
    lastActivity = Date.now()
    const key = `${sessionId}:${p.requestId}`
    let r = live.get(key)
    if (method === 'Network.requestWillBeSent') {
      if (r && p.redirectResponse) {
        r.status = p.redirectResponse.status
        r.redirected = true
        r.done = true
      }
      const memory = r && !p.redirectResponse && r.fromMemoryCache
      r = { sessionId, requestId: p.requestId, url: p.request.url, method: p.request.method, type: p.type,
        frameId: p.frameId, sessionType: sessions.get(sessionId).type }
      if (memory) r.fromMemoryCache = true
      live.set(key, r)
      byId.set(p.requestId, r)
      requests.push(r)
    } else if (method === 'Network.requestServedFromCache') {
      if (r) r.fromMemoryCache = true
    } else if (!(r ??= byId.get(p.requestId))) {
      return
    } else if (method === 'Network.responseReceived') {
      Object.assign(r, { status: p.response.status, mime: p.response.mimeType, type: p.type,
        fromDiskCache: p.response.fromDiskCache, fromServiceWorker: p.response.fromServiceWorker })
    } else if (method === 'Network.dataReceived') {
      r.dataLength = (r.dataLength ?? 0) + p.dataLength
    } else if (method === 'Network.requestWillBeSentExtraInfo') {
      r.sentCookie = Object.keys(p.headers).some((h) => h.toLowerCase() === 'cookie')
    } else if (method === 'Network.loadingFinished') {
      r.done = true
      r.finishedOn = sessionId
      if (eager) track(eager(r, (m, a, t) => cdp.send(m, a, sessionId, t)))
    } else if (method === 'Network.loadingFailed') {
      r.done = true
      r.failed = p.errorText + (p.canceled ? ' (canceled)' : '')
    }
  })

  if (serviceWorkers) {
    await cdp.send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true,
      flatten: true, filter: [{ type: 'service_worker' }] })
  }
  const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank', browserContextId: contextId })
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true })
  await setup(sessionId, { type: 'page', url: 'about:blank', targetId }, false)

  const tab = {
    sessionId, targetId, sessions, requests, setupErrors,
    send: (m, p, s = sessionId, t) => cdp.send(m, p, s, t),
    async settle({ quietMs = 1000, maxMs = 20000 } = {}) {
      const end = Date.now() + maxMs
      while (Date.now() < end) {
        await sleep(100)
        if (loaded && !work.size && Date.now() - lastActivity > quietMs) return true
      }
      return false
    },
    async goto(url, wait) {
      loaded = false
      lastActivity = Date.now()
      const r = await cdp.send('Page.navigate', { url }, sessionId, 45000)
      if (r.errorText) throw new Error(r.errorText)
      return tab.settle(wait)
    },
    drain: () => Promise.all([...work]),
    // Every frame of every page/iframe session, with the session that can address it.
    async frames() {
      const out = new Map()
      for (const [s, info] of sessions) {
        if (info.type !== 'page' && info.type !== 'iframe') continue
        const tree = await cdp.send('Page.getResourceTree', {}, s).catch(() => null)
        const walk = (n) => {
          // A remote child also appears in its parent's tree; its own session wins.
          const own = n.frame.id === info.targetId
          if (own || !out.has(n.frame.id)) {
            out.set(n.frame.id, { sessionId: s, frameId: n.frame.id, url: n.frame.url, resources: n.resources })
          }
          n.childFrames?.forEach(walk)
        }
        if (tree) walk(tree.frameTree)
      }
      return out
    },
    async close() {
      await cdp.send('Target.closeTarget', { targetId }).catch(() => {})
      sessions.clear()
    },
  }
  return tab
}
