// Packer that spools every record, then serializes in one pass, base64-encoding
// resources chunk by chunk. Holds at most one chunk of any resource.
import { Buffer } from 'node:buffer'
import { StringDecoder } from 'node:string_decoder'

const VOID = new Set(['img', 'meta', 'br', 'input', 'link', 'hr', 'source'])
export const CSP = "default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:; media-src data:; frame-src data:; form-action 'none'"
const text = (s) => s.replace(/[&<>]/g, (c) => (c === '&' ? '&amp;' : c === '<' ? '&lt;' : '&gt;'))
const attr = (s) => s.replace(/[&"]/g, (c) => (c === '&' ? '&amp;' : '&quot;'))

async function* lines(chunks) {
  const decoder = new StringDecoder('utf8')
  let rest = ''
  for await (const chunk of chunks) {
    const parts = (rest + decoder.write(chunk)).split('\n')
    rest = parts.pop()
    yield* parts
  }
  rest += decoder.end()
  if (rest) yield rest
}

// spool: {writer(key) -> {write(bytes), close()}, read(key) -> async iterable of bytes}
// sink: {write(string)}
export async function pack(source, spool, sink) {
  const mimes = new Map()
  const open = new Map()
  const nodes = await spool.writer('nodes')
  for await (const record of source) {
    if (record.t === 'ops') await nodes.write(Buffer.from(JSON.stringify(record.ops) + '\n'))
    else if (record.t === 'res') { mimes.set(record.h, record.mime); open.set(record.h, await spool.writer('r' + record.h)) }
    else if (record.t === 'data') await open.get(record.h).write(record.bin)
    else { await open.get(record.h).close(); open.delete(record.h) }
  }
  await nodes.close()

  let buffered = ''
  const flush = async () => { if (buffered) { await sink.write(buffered); buffered = '' } }
  const emit = async (s) => { buffered += s; if (buffered.length >= 65536) await flush() }
  const inline = async (h) => {
    if (!mimes.has(h)) throw new Error('missing resource ' + h)
    await emit(`data:${mimes.get(h)};base64,`)
    await flush()
    let carry = Buffer.alloc(0)
    for await (const chunk of spool.read('r' + h)) {
      const joined = carry.length ? Buffer.concat([carry, chunk]) : Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength)
      const whole = joined.length - (joined.length % 3)
      if (whole) await sink.write(joined.toString('base64', 0, whole))
      carry = Buffer.from(joined.subarray(whole))
    }
    if (carry.length) await sink.write(carry.toString('base64'))
  }
  const stack = []
  await emit('<!doctype html>')
  for await (const line of lines(spool.read('nodes'))) {
    for (const op of JSON.parse(line)) {
      if (op[0] === 'o') {
        const [, tag, attrs] = op
        await emit('<' + tag)
        for (const [name, value] of attrs) {
          await emit(` ${name}="`)
          if (typeof value === 'string') await emit(attr(value))
          else await inline(value.r)
          await emit('"')
        }
        await emit('>')
        if (tag === 'head') await emit(`<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${CSP}">`)
        stack.push(tag)
      } else if (op[0] === 'x') await emit(text(op[1]))
      else if (op[0] === 'css') await emit(op[1].replace(/<\//g, '<\\/'))
      else if (op[0] === 'cssref') await inline(op[1])
      else { const tag = stack.pop(); if (!VOID.has(tag)) await emit(`</${tag}>`) }
    }
  }
  await flush()
}

// The shape to avoid: resources and output all held as values in memory.
export async function packInMemory(source) {
  const files = new Map()
  const spool = {
    async writer(key) { const parts = []; files.set(key, parts); return { write: (b) => { parts.push(b) }, close() {} } },
    async *read(key) { yield key === 'nodes' ? Buffer.concat(files.get(key)) : Buffer.concat(files.get(key)) },
  }
  const out = []
  await pack(source, spool, { write: (s) => { out.push(s) } })
  return out.join('')
}
