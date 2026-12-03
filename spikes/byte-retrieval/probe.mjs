// Asks every method for one resource and grades each answer.
import { responseBody, resourceContent, networkLoad, grade } from './methods.mjs'

// Collects getResponseBody the moment each load finishes, as the driver would.
export const eagerStore = () => {
  const bodies = new Map()
  return { bodies, eager: async (r, send) => { bodies.set(r, await responseBody(send, r.requestId)) } }
}

export async function ask(tab, frames, bodies, site, c, { timeout = 60000 } = {}) {
  const frame = [...frames.values()].find((f) => f.url === c.frame)
  const hops = tab.requests.filter((r) => r.url === c.url && !r.redirected)
  // A redirected URL has no body of its own; follow its request id to the final hop.
  const first = tab.requests.find((r) => r.url === c.url && r.redirected)
  const hit = hops[0] ?? (first && tab.requests.findLast((r) => r.requestId === first.requestId && !r.redirected))
  // Looked up at grading time: a URL the page never requested is first served to a network load.
  const g = (got) => {
    const expected = c.expected ?? site.state.served.get(c.finalUrl ?? c.url)
    return got.error ? `fail: ${got.error}` : expected ? grade(got, expected, c.charset) : 'bytes with nothing to compare'
  }
  const on = (session) => (m, a, t) => tab.send(m, a, session, t)
  const out = { case: c.name, requested: !!hit }
  if (hit) {
    Object.assign(out, { status: hit.status, failed: hit.failed, memory: hit.fromMemoryCache,
      disk: hit.fromDiskCache, viaWorker: hit.fromServiceWorker, on: hit.sessionType, hops: hops.length })
    out.eager = bodies.has(hit) ? g(bodies.get(hit)) : 'fail: no loadingFinished'
    let late = await responseBody(on(hit.sessionId), hit.requestId, timeout)
    if (late.error && hit.finishedOn && hit.finishedOn !== hit.sessionId) {
      late = await responseBody(on(hit.finishedOn), hit.requestId, timeout)
    }
    out.late = g(late)
  } else out.eager = out.late = 'fail: no request event'
  if (!frame) {
    out.content = out.load = out.loadNoCred = 'fail: frame not found'
    return out
  }
  out.listed = frame.resources.some((r) => r.url === c.url)
  out.content = g(c.url === frame.url || !c.isDocument
    ? await resourceContent(on(frame.sessionId), frame.frameId, c.url, timeout)
    : { error: 'not a frame document' })
  for (const [key, includeCredentials] of [['load', true], ['loadNoCred', false]]) {
    const before = site.state.log.length
    const got = await networkLoad(on(frame.sessionId), frame.frameId, c.url,
      { disableCache: false, includeCredentials }, timeout)
    const toServer = site.state.log.slice(before).filter((l) => l.url === c.url)
    out[key] = g(got) + (got.status >= 300 ? ` [status ${got.status}]` : '')
    out[`${key}Refetched`] = toServer.length > 0
    if (toServer.some((l) => l.cookie)) out[`${key}Cookie`] = true
  }
  const worker = c.worker && [...tab.sessions].find(([, s]) => s.type === 'worker')
  if (worker) {
    out.workerLoad = g(await networkLoad(on(worker[0]), undefined, c.url,
      { disableCache: false, includeCredentials: true }, timeout))
  }
  return out
}
