// Throwaway experiment (E5, E6). Not engine code; never merge.
const MiB = 1024 * 1024

async function open(env) {
  const conn = await env.BROWSER.launch()
  const res = await conn.webSocket.fetch('https://browser-binding.invalid', { headers: { Upgrade: 'websocket' } })
  const ws = res.webSocket
  if (!ws) throw new Error('no websocket, status ' + res.status)
  ws.accept()
  const pending = new Map(), events = []
  let id = 0, closed = null
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data)
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id) }
    else if (m.method) events.push(m)
  })
  const fail = (why) => { closed = why; for (const f of pending.values()) f({ error: { message: why } }); pending.clear() }
  ws.addEventListener('close', (e) => fail(`socket closed ${e.code} ${e.reason}`))
  ws.addEventListener('error', (e) => fail(`socket error ${e.message || ''}`))
  const send = (method, params = {}, sessionId, ms = 15000) => new Promise((resolve, reject) => {
    if (closed) return reject(new Error(closed))
    const n = ++id
    const t = setTimeout(() => { pending.delete(n); reject(new Error('timeout')) }, ms)
    pending.set(n, (m) => { clearTimeout(t); m.error ? reject(new Error(m.error.message)) : resolve(m.result) })
    try { ws.send(JSON.stringify({ id: n, method, params, sessionId })) } catch (e) { clearTimeout(t); reject(e) }
  })
  const close = async () => { try { ws.close() } catch {} try { await env.BROWSER.closeSession(conn.sessionId) } catch {} }
  return { send, events, close, closedReason: () => closed }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function page(c) {
  const { browserContextId } = await c.send('Target.createBrowserContext')
  const { targetId } = await c.send('Target.createTarget', { url: 'about:blank', browserContextId })
  const { sessionId } = await c.send('Target.attachToTarget', { targetId, flatten: true })
  return { browserContextId, targetId, sessionId }
}

async function methods(env) {
  const c = await open(env), out = {}
  const step = async (name, fn) => { try { out[name] = { ok: true, ...(await fn() || {}) } } catch (e) { out[name] = { ok: false, error: String(e.message).slice(0, 200) } } }
  let ctx, s, requestId, frameId
  try {
    await step('Browser.getVersion', async () => ({ product: (await c.send('Browser.getVersion')).product }))
    await step('context+target+attach', async () => { ctx = await page(c); s = ctx.sessionId })
    if (!s) return out
    const p = (m, a, ms) => c.send(m, a, s, ms)
    await step('Target.setAutoAttach', () => p('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: false, flatten: true }).then(() => {}))
    await step('Page.enable', () => p('Page.enable').then(() => {}))
    await step('Runtime.enable', () => p('Runtime.enable').then(() => {}))
    await step('Network.enable(buffers)', () => p('Network.enable', { maxTotalBufferSize: 50 * MiB, maxResourceBufferSize: 20 * MiB }).then(() => {}))
    await step('Page.addScriptToEvaluateOnNewDocument(world)', () => p('Page.addScriptToEvaluateOnNewDocument', { source: 'globalThis.__spike = 1', worldName: 'pm' }).then(() => {}))
    await step('Emulation.setDeviceMetricsOverride', () => p('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true }).then(() => {}))
    await step('Page.navigate', async () => { const r = await p('Page.navigate', { url: 'https://example.com/' }); frameId = r.frameId; await sleep(2500); requestId = c.events.find((e) => e.method === 'Network.responseReceived' && e.params.type === 'Document')?.params.requestId; return { errorText: r.errorText, sawDocumentResponse: !!requestId } })
    await step('Network.getResponseBody', async () => ({ length: (await p('Network.getResponseBody', { requestId })).body.length }))
    await step('Page.getResourceContent', async () => ({ length: (await p('Page.getResourceContent', { frameId, url: 'https://example.com/' })).content.length }))
    await step('Network.loadNetworkResource+IO.read', async () => { const { resource } = await p('Network.loadNetworkResource', { frameId, url: 'https://example.com/', options: { disableCache: false, includeCredentials: false } }); if (!resource.stream) return { success: resource.success, status: resource.httpStatusCode }; const chunk = await p('IO.read', { handle: resource.stream, size: 65536 }); await p('IO.close', { handle: resource.stream }); return { status: resource.httpStatusCode, firstChunk: chunk.data.length, base64: !!chunk.base64Encoded } })
    await step('Page.createIsolatedWorld+evaluate', async () => { const { executionContextId } = await p('Page.createIsolatedWorld', { frameId, worldName: 'pm2' }); const r = await p('Runtime.evaluate', { expression: 'document.title', contextId: executionContextId, returnByValue: true }); return { title: r.result.value } })
    await step('DOM.getDocument(pierce)', () => p('DOM.getDocument', { depth: -1, pierce: true }).then(() => {}))
    await step('DOMSnapshot.captureSnapshot', () => p('DOMSnapshot.captureSnapshot', { computedStyles: ['display'] }).then(() => {}))
    await step('Page.captureSnapshot(mhtml)', async () => ({ length: (await p('Page.captureSnapshot', { format: 'mhtml' })).data.length }))
    await step('Page.captureScreenshot', async () => ({ length: (await p('Page.captureScreenshot', { format: 'png' })).data.length }))
    await step('Network.setCookie+getCookies', async () => { await p('Network.setCookie', { name: 'a', value: '1', url: 'https://example.com/' }); return { count: (await p('Network.getCookies', { urls: ['https://example.com/'] })).cookies.length } })
    await step('Emulation.setDocumentCookieDisabled', () => p('Emulation.setDocumentCookieDisabled', { disabled: true }).then(() => {}))
    await step('Fetch.enable+continueRequest', async () => { await p('Fetch.enable', { patterns: [{ urlPattern: '*' }] }); const before = c.events.length; const nav = p('Page.navigate', { url: 'https://example.com/?f=1' }); let paused; for (let i = 0; i < 40 && !paused; i++) { await sleep(100); paused = c.events.slice(before).find((e) => e.method === 'Fetch.requestPaused') } if (paused) await p('Fetch.continueRequest', { requestId: paused.params.requestId }); await nav; await p('Fetch.disable'); return { paused: !!paused } })
    await step('JavaScript disabled + isolated world', async () => { await p('Emulation.setScriptExecutionDisabled', { value: true }); const r = await p('Page.navigate', { url: 'data:text/html,<title>no</title><script>document.title="ran"</script>' }); await sleep(700); const { executionContextId } = await p('Page.createIsolatedWorld', { frameId: r.frameId, worldName: 'pm3' }); const v = await p('Runtime.evaluate', { expression: 'document.title', contextId: executionContextId, returnByValue: true }); return { titleSeenByOurWorld: v.result.value } })
    await step('Target.disposeBrowserContext', () => c.send('Target.disposeBrowserContext', { browserContextId: ctx.browserContextId }).then(() => {}))
  } finally { await c.close() }
  return out
}

async function size(env, mib, direction) {
  const c = await open(env), started = Date.now()
  try {
    const { sessionId } = await page(c)
    const n = Math.round(mib * MiB)
    if (direction === 'receive') {
      const r = await c.send('Runtime.evaluate', { expression: `'a'.repeat(${n})`, returnByValue: true }, sessionId, 40000)
      return { direction, mib, ok: r.result.value?.length === n, ms: Date.now() - started }
    }
    const r = await c.send('Runtime.evaluate', { expression: `"${'a'.repeat(n)}".length`, returnByValue: true }, sessionId, 40000)
    return { direction, mib, ok: r.result.value === n, ms: Date.now() - started }
  } catch (e) {
    return { direction, mib, ok: false, error: String(e.message).slice(0, 300), closed: c.closedReason(), ms: Date.now() - started }
  } finally { await c.close() }
}

// Records only whether each private address answers; never reads a body.
async function egress(env) {
  const c = await open(env), out = []
  try {
    const { sessionId } = await page(c)
    await c.send('Network.enable', {}, sessionId)
    for (const url of ['http://127.0.0.1/', 'http://localhost/', 'http://[::1]/', 'http://10.0.0.1/', 'http://192.168.0.1/', 'http://169.254.169.254/']) {
      const before = c.events.length
      try {
        const r = await c.send('Page.navigate', { url }, sessionId, 8000)
        await sleep(500)
        const resp = c.events.slice(before).find((e) => e.method === 'Network.responseReceived' && e.params.type === 'Document')
        out.push({ url, errorText: r.errorText || null, status: resp?.params.response.status ?? null })
      } catch (e) { out.push({ url, errorText: String(e.message).slice(0, 100), status: null }) }
      await c.send('Page.stopLoading', {}, sessionId, 3000).catch(() => {})
    }
  } finally { await c.close() }
  return out
}

export default {
  async fetch(request, env) {
    if (!env.TOKEN || request.headers.get('x-spike-token') !== env.TOKEN) return new Response('not found', { status: 404 })
    const u = new URL(request.url)
    try {
      if (u.pathname === '/methods') return Response.json(await methods(env))
      if (u.pathname === '/egress') return Response.json(await egress(env))
      if (u.pathname === '/size') return Response.json(await size(env, Number(u.searchParams.get('mib')), u.searchParams.get('dir')))
      if (u.pathname === '/limits') return Response.json(await env.BROWSER.limits())
      return new Response('not found', { status: 404 })
    } catch (e) { return Response.json({ fatal: String(e.message).slice(0, 300) }, { status: 500 }) }
  },
}
