import { readFile } from 'node:fs/promises'
import { createServer, type RequestListener, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { extname, join } from 'node:path'
import { FIXTURES_ROOT, fillOrigins, fixtureNames, listFiles, type Origins } from './manifest.ts'

const TYPES: Record<string, string> = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.png': 'image/png',
  '.ttf': 'font/ttf',
}

export interface FixtureServer {
  /** Two origins that serve the same files: one on 127.0.0.1 and one on localhost. */
  origins: Origins
  close(): Promise<void>
}

// A request can only name a file in this index, so no request path ever reaches the file system.
async function indexFiles(root: string): Promise<Map<string, string>> {
  const index = new Map<string, string>()
  for (const name of await fixtureNames(root))
    for (const path of await listFiles(join(root, name)))
      index.set(`/${name}/${path}`, join(root, name, path))
  return index
}

function requestPath(url: string): string {
  try {
    return decodeURIComponent(url.split('?', 1)[0] as string)
  } catch {
    return ''
  }
}

function serve(files: Map<string, string>, origins: Origins): RequestListener {
  return async (request, response) => {
    const file = files.get(requestPath(request.url ?? ''))
    if (file === undefined) {
      response.writeHead(404, { 'content-type': 'text/plain' }).end('not found')
      return
    }
    const type = TYPES[extname(file)] ?? 'application/octet-stream'
    try {
      const bytes = await readFile(file)
      const body = type.startsWith('text/') ? fillOrigins(bytes.toString('utf8'), origins) : bytes
      // Browsers refuse a font from another origin without this header.
      if (type === 'font/ttf') response.setHeader('access-control-allow-origin', '*')
      response.writeHead(200, { 'content-type': type, 'cache-control': 'no-store' }).end(body)
    } catch {
      response.writeHead(500, { 'content-type': 'text/plain' }).end('could not read the file')
    }
  }
}

function listen(server: Server, port: number, address: string): Promise<number> {
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, address, () => {
      server.off('error', reject)
      resolve((server.address() as AddressInfo).port)
    })
  })
}

function stop(server: Server): Promise<void> {
  return new Promise((resolve) => {
    server.close(() => resolve())
    server.closeAllConnections()
  })
}

// A client may resolve "localhost" to either loopback address, so both must be ours on one port.
async function listenLocalhost(handler: RequestListener, attempts = 5) {
  const ipv4 = createServer(handler)
  const port = await listen(ipv4, 0, '127.0.0.1')
  const ipv6 = createServer(handler)
  try {
    await listen(ipv6, port, '::1')
    return { port, servers: [ipv4, ipv6] }
  } catch (error) {
    const { code } = error as NodeJS.ErrnoException
    if (code === 'EADDRNOTAVAIL' || code === 'EAFNOSUPPORT') return { port, servers: [ipv4] }
    await stop(ipv4)
    if (code === 'EADDRINUSE' && attempts > 1) return listenLocalhost(handler, attempts - 1)
    throw error
  }
}

/** Serves every fixture under `root` on two origins, on loopback addresses and free ports. */
export async function startFixtureServer(root = FIXTURES_ROOT): Promise<FixtureServer> {
  const origins: Origins = ['', '']
  const handler = serve(await indexFiles(root), origins)
  const first = createServer(handler)
  const firstPort = await listen(first, 0, '127.0.0.1')
  const second = await listenLocalhost(handler).catch(async (error: unknown) => {
    await stop(first)
    throw error
  })
  origins[0] = `http://127.0.0.1:${firstPort}`
  origins[1] = `http://localhost:${second.port}`

  let closed: Promise<unknown> | undefined
  return {
    origins,
    async close() {
      closed ??= Promise.all([first, ...second.servers].map(stop))
      await closed
    },
  }
}
