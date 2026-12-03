// The three ways of asking Chrome for bytes, each returning {bytes} or {error}.
import { createHash } from 'node:crypto'

export const sha = (b) => createHash('sha256').update(b).digest('hex').slice(0, 16)

const decode = (body, base64) => Buffer.from(body, base64 ? 'base64' : 'utf8')
const fail = (e) => ({ error: e.message.slice(0, 120) })

export async function responseBody(send, requestId, timeout = 60000) {
  try {
    const r = await send('Network.getResponseBody', { requestId }, timeout)
    return { bytes: decode(r.body, r.base64Encoded), text: !r.base64Encoded }
  } catch (e) { return fail(e) }
}

export async function resourceContent(send, frameId, url, timeout = 60000) {
  try {
    const r = await send('Page.getResourceContent', { frameId, url }, timeout)
    return { bytes: decode(r.content, r.base64Encoded), text: !r.base64Encoded }
  } catch (e) { return fail(e) }
}

export async function networkLoad(send, frameId, url, options, timeout = 60000) {
  try {
    const { resource } = await send('Network.loadNetworkResource', { frameId, url, options }, timeout)
    if (!resource.stream) return { error: resource.netErrorName ?? `status ${resource.httpStatusCode}, no stream` }
    const chunks = []
    for (;;) {
      const r = await send('IO.read', { handle: resource.stream, size: 4 << 20 }, timeout)
      chunks.push(decode(r.data, r.base64Encoded))
      if (r.eof) break
    }
    await send('IO.close', { handle: resource.stream }, timeout)
    return { bytes: Buffer.concat(chunks), status: resource.httpStatusCode,
      success: resource.success }
  } catch (e) { return fail(e) }
}

// How retrieved bytes relate to what the server sent.
export function grade(got, expected, charset = 'utf-8') {
  if (got.error) return `fail: ${got.error}`
  const b = got.bytes
  if (b.equals(expected)) return 'exact'
  if (!b.length) return 'empty'
  if (got.text && b.toString() === new TextDecoder(charset).decode(expected)) return 'decoded text'
  if (b.length < expected.length && expected.includes(b)) return `partial ${b.length}/${expected.length}`
  return `differs ${b.length}/${expected.length}`
}
