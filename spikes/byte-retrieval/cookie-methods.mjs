// Candidate ways of turning cookies off, as per-session hooks.
import { sleep } from './cdp.mjs'
const without = (headers, name) => headers.filter((h) => h.name.toLowerCase() !== name)

const intercept = (patterns) => async (send) => {
  await send('Fetch.enable', { patterns })
}

export function onPaused(p, send) {
  const response = p.responseStatusCode !== undefined || p.responseErrorReason !== undefined
  let step
  if (!response) {
    const headers = Object.entries(p.request.headers).map(([name, value]) => ({ name, value }))
    step = send('Fetch.continueRequest', { requestId: p.requestId, headers: without(headers, 'cookie') })
  } else if (p.responseStatusCode !== undefined) {
    step = send('Fetch.continueResponse', { requestId: p.requestId, responseCode: p.responseStatusCode,
      responseHeaders: without(p.responseHeaders ?? [], 'set-cookie') })
  } else step = send('Fetch.continueRequest', { requestId: p.requestId })
  step.catch(() => {})
}

// Chrome sends nothing: the host answers every paused request itself, without cookies.
async function fulfilFromHost(p, send) {
  try {
    const headers = new Headers(p.request.headers)
    for (const h of ['cookie', 'accept-encoding']) headers.delete(h)
    const r = await fetch(p.request.url, { method: p.request.method, headers, body: p.request.postData,
      redirect: 'manual', signal: AbortSignal.timeout(5000) })
    const type = r.headers.get('content-type') ?? ''
    const body = type.startsWith('text/event-stream') ? Buffer.alloc(0) : Buffer.from(await r.arrayBuffer())
    const kept = [...r.headers].filter(([n]) => !['set-cookie', 'content-encoding', 'content-length'].includes(n))
    await send('Fetch.fulfillRequest', { requestId: p.requestId, responseCode: r.status,
      responseHeaders: kept.map(([name, value]) => ({ name, value })), body: body.toString('base64') })
  } catch {
    await send('Fetch.failRequest', { requestId: p.requestId, errorReason: 'Failed' }).catch(() => {})
  }
}

// Not a protocol method: the protocol drives Chrome's own settings page and its private API.
export async function blockInSettingsPage(browser) {
  const { cdp } = browser
  const { targetId } = await cdp.send('Target.createTarget', { url: 'chrome://settings/content/cookies' })
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true })
  await sleep(1500)
  const r = await cdp.send('Runtime.evaluate', { awaitPromise: true, returnByValue: true,
    expression: `new Promise((done) => { chrome.send('setDefaultValueForContentType', ['cookies', 'block'])
      setTimeout(() => done(true), 500) })` }, sessionId)
  if (r.exceptionDetails) throw new Error('settings page refused')
  await cdp.send('Target.closeTarget', { targetId })
}

const permission = async (browser, origins) => {
  for (const origin of origins) {
    for (const name of ['storage-access', 'top-level-storage-access']) {
      await browser.cdp.send('Browser.setPermission', { permission: { name }, setting: 'denied', origin })
    }
  }
}

export const candidates = {
  'none (control)': {},
  'Emulation.setDocumentCookieDisabled': {
    cookieHook: async (send, type) => {
      if (type === 'page' || type === 'iframe') await send('Emulation.setDocumentCookieDisabled', { disabled: true })
    },
  },
  'Network.setCookieControls (third-party)': {
    cookieHook: async (send) => { await send('Network.setCookieControls', { enableThirdPartyCookieRestriction: true }) },
  },
  'Network.setExtraHTTPHeaders Cookie empty': {
    cookieHook: async (send) => { await send('Network.setExtraHTTPHeaders', { headers: { Cookie: '' } }) },
  },
  'Fetch interception, both stages': {
    cookieHook: intercept([{ urlPattern: '*', requestStage: 'Request' }, { urlPattern: '*', requestStage: 'Response' }]),
    onPaused,
  },
  'Browser.setPermission storage-access denied': { prepare: permission },
  'Fetch fulfilled by the host': {
    cookieHook: intercept([{ urlPattern: '*', requestStage: 'Request' }]),
    onPaused: fulfilFromHost,
  },
  'settings page driven over the protocol': { prepare: blockInSettingsPage },
  // Not a protocol method: a content setting written into the fresh profile before launch.
  'profile preference: block cookies': {
    prefs: { profile: { default_content_setting_values: { cookies: 2 } } },
  },
}
