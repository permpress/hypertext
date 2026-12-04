// Part 2: can the whole output be verified in Chrome, and how does design A compare?
// One case per process (the parent measures Node's peak with /usr/bin/time -l); prints one RESULT line.
//   node src/big.mjs <design> <method> <sizeMiB> <shape> [chunkMiB]
//   design A: verify the skeleton in Chrome, then write.   design B: write, then verify the whole bytes.
//   design open: write, then only load the file in Chrome (no verifier) and look at the images.
//   methods for B: fetch (loopback HTTP), chunks (Runtime.evaluate pushes), navigate (file: load), setcontent.
import { execFileSync } from 'node:child_process'
import { createCipheriv, createHash } from 'node:crypto'
import { once } from 'node:events'
import { createReadStream, createWriteStream, mkdirSync, rmSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { pathToFileURL } from 'node:url'
import { PNG } from './fixtures.mjs'
import { base64Chunks } from './pack.mjs'
import { chooseTokenPrefix, serializeFrame } from './serialize.mjs'
import { matchTrees, PARSE_TREE_SOURCE, withChromeVerifier } from './verify.mjs'

const [design, method, sizeArg, shape, chunkArg = '4'] = process.argv.slice(2)
const MiB = 1024 * 1024
const size = Number(sizeArg) * MiB
const DIR = '/private/tmp/claude-501/e8/big'
mkdirSync(DIR, { recursive: true })
const file = `${DIR}/out-${design}-${method}-${sizeArg}-${shape}.html`

const marks = []
const t0 = performance.now()
const mark = (label, extra = {}) => marks.push({ label, ms: Math.round(performance.now() - t0), nodeRssMiB: Math.round(process.memoryUsage().rss / MiB), ...extra })

// ---- the page: one image of `size` bytes of output, or many of 100 KiB ------------------------------
const RESOURCE_BYTES = shape === 'single' ? Math.floor((size * 3) / 4) : 100 * 1024
const COUNT = shape === 'single' ? 1 : Math.ceil(size / Math.ceil((RESOURCE_BYTES * 4) / 3))
// A valid 1x1 PNG, then keystream bytes: decoders ignore the tail, the address still carries it. Deterministic, so the content can be checked.
async function* resourceChunks(index) {
  const key = Buffer.alloc(16, index % 251)
  const cipher = createCipheriv('aes-128-ctr', key, Buffer.alloc(16))
  const zeros = Buffer.alloc(256 * 1024)
  let left = RESOURCE_BYTES
  let first = true
  while (left > 0) {
    const chunk = cipher.update(zeros.subarray(0, Math.min(zeros.length, left)))
    if (first) PNG.copy(chunk, 0, 0, Math.min(PNG.length, chunk.length))
    first = false
    left -= chunk.length
    yield chunk
  }
}
const model = {
  lang: 'en',
  head: [{ tag: 'title', kids: ['big'] }],
  body: [{ tag: 'p', kids: ['before'] }, ...Array.from({ length: COUNT }, (_, i) => ({ tag: 'img', attrs: [['src', { resource: `r${i}` }], ['alt', 'x']], kids: [] }))],
}
const resources = new Map(Array.from({ length: COUNT }, (_, i) => [`r${i}`, { mediaType: 'image/png', status: 'loaded' }]))
let counter = 0
const tokenPrefix = chooseTokenPrefix([])
const context = { resources, tokenPrefix, frameDepth: 8, uses: [], nextToken: () => `${tokenPrefix}${(counter++).toString(36).padStart(8, '0')}` }
const skeleton = serializeFrame(model, context, 0)
const handleIndex = (handle) => Number(handle.slice(1))
mark('skeleton', { skeletonChars: skeleton.html.length, uses: context.uses.length })

/** Streams skeleton and base64 to `path`, one resource chunk at a time. Returns total bytes. */
async function writeOutput(path) {
  const out = createWriteStream(path)
  let total = 0
  const put = async (b) => {
    total += b.length
    if (!out.write(b)) await once(out, 'drain')
  }
  let position = 0
  for (const use of context.uses) {
    const at = skeleton.html.indexOf(use.token, position)
    await put(Buffer.from(skeleton.html.slice(position, at)))
    for await (const piece of base64Chunks(resourceChunks(handleIndex(use.handle)))) await put(piece)
    position = at + use.token.length
  }
  await put(Buffer.from(skeleton.html.slice(position)))
  out.end()
  await once(out, 'finish')
  return total
}

// ---- Chrome's memory: the RSS of every descendant of this process (another experiment runs Chromes too) -
let chromePeak = 0
const sampler = setInterval(() => {
  try {
    const rows = execFileSync('/bin/ps', ['-axo', 'pid=,ppid=,rss='], { encoding: 'utf8', maxBuffer: 1 << 26 })
      .split('\n')
      .map((line) => line.trim().split(/\s+/).map(Number))
      .filter((r) => r.length === 3)
    const mine = new Set([process.pid])
    for (let grew = true; grew; ) {
      grew = false
      for (const [pid, ppid] of rows) if (mine.has(ppid) && !mine.has(pid)) (mine.add(pid), (grew = true))
    }
    let sum = 0
    for (const [pid, , rss] of rows) if (pid !== process.pid && mine.has(pid)) sum += rss
    chromePeak = Math.max(chromePeak, sum / 1024)
  } catch {}
}, 150)

const SHORTEN = 64 * 1024
/** The page-side tree reader for big files: attribute values over 64 KiB become `head...[length,sha256]`. */
const DIGEST_SOURCE = `async (input, depth) => {
  const parse = ${PARSE_TREE_SOURCE}
  const tree = parse(input, depth)
  const hex = (d) => [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('')
  const walk = async (el) => {
    for (const a of el.attributes) if (a[1].length > ${SHORTEN}) {
      const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(a[1]))
      a[1] = a[1].slice(0, 40) + '...[' + a[1].length + ',' + hex(d) + ']'
    }
    for (const k of el.children) if (typeof k === 'object' && 'name' in k) await walk(k)
  }
  await walk(tree.root)
  return JSON.stringify(tree)
}`

/** The intended tree for the whole bytes: tokens replaced by the real base64, shortened the same way. */
async function intendedWholeTree() {
  const tree = JSON.parse(JSON.stringify(skeleton.tree))
  const byToken = new Map(context.uses.map((u) => [u.token, u]))
  const walk = async (el) => {
    for (const a of el.attributes) {
      const m = /^(data:image\/png;base64,)(.+)$/.exec(a[1])
      const use = m && byToken.get(m[2])
      if (!use) continue
      const hash = createHash('sha256')
      let length = 0
      const head = []
      hash.update(m[1])
      length += m[1].length
      for await (const piece of base64Chunks(resourceChunks(handleIndex(use.handle)))) {
        hash.update(piece)
        length += piece.length
        if (head.length < 40) head.push(piece.subarray(0, 40).toString('latin1'))
      }
      if (length <= SHORTEN) throw new Error('value below the shortening threshold')
      a[1] = `${(m[1] + head.join('')).slice(0, 40)}...[${length},${hash.digest('hex')}]`
    }
    for (const k of el.children) if (typeof k === 'object' && 'name' in k) await walk(k)
  }
  await walk(tree.root)
  return tree
}

const report = { design, method, sizeMiB: Number(sizeArg), shape, resources: COUNT }
try {
  if (design === 'A') {
    // Verify the skeleton, and write only after the verdict.
    await withChromeVerifier(async (verify) => {
      const bytes = new TextEncoder().encode(skeleton.html)
      mark('A: skeleton encoded', { bytes: bytes.length })
      const verdict = await verify(bytes, skeleton.tree)
      mark('A: verdict', { verdict: verdict.ok })
      report.verdict = verdict.ok
    })
    report.outputBytes = await writeOutput(file)
    mark('A: output written', { outputBytes: report.outputBytes })
  } else {
    report.outputBytes = await writeOutput(file)
    mark('output written', { outputBytes: report.outputBytes })
    const server = createServer((request, response) => {
      if (request.url === '/blank.html') return response.writeHead(200, { 'content-type': 'text/html' }).end('<!doctype html><title>x</title>')
      response.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': statSync(file).size, 'access-control-allow-origin': '*' })
      createReadStream(file).pipe(response)
    })
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
    const origin = `http://127.0.0.1:${server.address().port}`
    try {
      await withChromeVerifier(
        async (_verifyBytes, { devTools, sessionId, evaluate }) => {
          if (method !== 'navigate') {
            // A page on a loopback origin: a secure context, so crypto.subtle exists, and fetch may reach the server.
            await devTools.send('Page.navigate', { url: `${origin}/blank.html` }, sessionId)
            for (let i = 0; i < 100 && (await evaluate('location.href')) !== `${origin}/blank.html`; i++) await new Promise((r) => setTimeout(r, 100))
          }
          await evaluate(`globalThis.parseDigest = ${DIGEST_SOURCE}; globalThis.parseTree = ${PARSE_TREE_SOURCE}`)
          let source // an expression naming what the page parses
          if (method === 'fetch') {
            mark('fetch start')
            const length = await evaluate(`(async () => {
              const r = await fetch(${JSON.stringify(`${origin}/out.html`)})
              const buf = await r.arrayBuffer()
              globalThis.text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(buf)
              return globalThis.text.length
            })()`)
            mark('fetched and decoded in Chrome', { chars: length })
            source = 'globalThis.text'
          } else if (method === 'literal') {
            // B9d's verifyBytes as written: decode in Node, send the whole text in one Runtime.evaluate.
            const { readFileSync } = await import('node:fs')
            const bytes = readFileSync(file)
            const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
            mark('decoded in Node', { chars: text.length })
            const expression = `globalThis.text = ${JSON.stringify(text)}; globalThis.text.length`
            mark('expression built', { expressionChars: expression.length })
            const chars = await evaluate(expression)
            mark('sent in one evaluate', { chars })
            source = 'globalThis.text'
          } else if (method === 'chunks') {
            const chunkSize = Number(chunkArg) * MiB
            await evaluate('globalThis.parts = []')
            let sent = 0
            for await (const part of createReadStream(file, { highWaterMark: chunkSize, encoding: 'latin1' })) {
              await evaluate(`globalThis.parts.push(${JSON.stringify(part)})`)
              sent += part.length
            }
            mark('chunks sent', { sent })
            const chars = await evaluate('globalThis.text = globalThis.parts.join(""); delete globalThis.parts; globalThis.text.length')
            mark('chunks joined in Chrome', { chars })
            source = 'globalThis.text'
          } else if (method === 'setcontent') {
            const { frameTree } = await devTools.send('Page.getFrameTree', {}, sessionId)
            let all = ''
            for await (const part of createReadStream(file, { encoding: 'latin1' })) all += part
            mark('read for setDocumentContent', { chars: all.length })
            await devTools.send('Page.setDocumentContent', { frameId: frameTree.frame.id, html: all }, sessionId)
            mark('setDocumentContent returned')
            source = 'document'
          } else if (method === 'navigate') {
            await devTools.send('Page.navigate', { url: pathToFileURL(file).href }, sessionId)
            for (let i = 0; i < 600; i++) {
              if ((await evaluate('document.readyState')) === 'complete' && (await evaluate('location.protocol')) === 'file:') break
              await new Promise((r) => setTimeout(r, 250))
            }
            await evaluate(`globalThis.parseDigest = ${DIGEST_SOURCE}`)
            mark('file: loaded')
            source = 'document'
          } else throw new Error(`unknown method ${method}`)
          if (process.env.FULLTREE) {
            // B9d as written: the whole parsed tree comes back by value, big attribute included.
            const full = await evaluate(`JSON.stringify(parseTree(${source}, 8))`)
            mark('full tree returned by value', { returnedChars: full.length })
          }
          const parsed = await evaluate(`parseDigest(${source}, 8)`)
          mark('parsed in Chrome, digest tree returned', { returnedChars: parsed.length })
          const verdict = matchTrees(await intendedWholeTree(), JSON.parse(parsed))
          mark('judged', { verdict: verdict.ok })
          report.verdict = verdict.ok ? 'ok' : `${verdict.reason} ${verdict.path} ${verdict.detail}`
          if (design === 'open') {
            report.images = await evaluate(`[...document.images].map((i) => ({ complete: i.complete, width: i.naturalWidth }))`)
          }
        },
        { localOrigins: [origin] },
      )
    } finally {
      server.close()
    }
  }
  report.ok = true
} catch (error) {
  report.ok = false
  report.error = String(error.message ?? error).slice(0, 300)
  mark('failed')
} finally {
  clearInterval(sampler)
}
report.chromePeakRssMiB = Math.round(chromePeak)
report.marks = marks
report.totalMs = Math.round(performance.now() - t0)
try {
  rmSync(file)
} catch {}
console.log(`RESULT ${JSON.stringify(report)}`)
process.exit(0)
