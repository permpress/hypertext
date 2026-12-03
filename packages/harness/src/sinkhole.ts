// A SOCKS5 proxy on a loopback address that notes where each connection wants to go, then refuses it,
// unless it goes to a local server that the caller named. A browser asks for the destination before it
// sends anything there, so a bare TCP connection and the start of a TLS one are both seen.
import { type AddressInfo, connect, createServer, type Socket } from 'node:net'

const VERSION = 5
const NAME_ADDRESS = 3
const NO_AUTHENTICATION = Uint8Array.of(VERSION, 0)
// "Succeeded" and "host unreachable", each followed by an address that means nothing.
const SUCCESS = Uint8Array.of(VERSION, 0, 0, 1, 0, 0, 0, 0, 0, 0)
const REFUSAL = Uint8Array.of(VERSION, 4, 0, 1, 0, 0, 0, 0, 0, 0)

export interface Sinkhole {
  port: number
  /**
   * One entry for each connection so far that was not passed on: "name:port", or a note that none
   * was named.
   */
  attempts(): string[]
  close(): Promise<void>
}

/** The length of the greeting at the start of `bytes`: version, count, then that many methods. */
function greetingLength(bytes: Buffer): number | undefined {
  const methods = bytes[1]
  if (bytes[0] !== VERSION || methods === undefined || bytes.length < 2 + methods) return undefined
  return 2 + methods
}

// A request is version, command, zero, address type, then for a name its length, the name and two
// bytes of port. Chrome sends every destination as a name, addresses in numbers included.
function destination(request: Buffer): string | undefined {
  const length = request[4]
  if (request[3] !== NAME_ADDRESS || length === undefined || request.length < 5 + length + 2)
    return undefined
  const name = request.toString('latin1', 5, 5 + length)
  return `${name}:${request.readUInt16BE(5 + length)}`
}

// The address is fixed, so that nothing a caller names can send a byte off this machine.
function passOn(browser: Socket, port: number): void {
  const upstream = connect(port, '127.0.0.1', () => {
    browser.write(SUCCESS)
    browser.pipe(upstream).pipe(browser)
  })
  upstream.on('error', () => browser.destroy())
  browser.on('close', () => upstream.destroy())
}

/** Reads one connection up to its destination, then hands both to `onDestination`. */
function readDestination(socket: Socket, onDestination: (destination: string) => void): void {
  let received = Buffer.alloc(0)
  let isGreeted = false
  const read = (chunk: Buffer) => {
    received = Buffer.concat([received, chunk])
    if (!isGreeted) {
      const length = greetingLength(received)
      if (length === undefined) return
      received = received.subarray(length)
      isGreeted = true
      socket.write(NO_AUTHENTICATION)
    }
    const target = destination(received)
    if (target === undefined) return
    socket.off('data', read)
    onDestination(target)
  }
  socket.on('data', read)
}

/**
 * Refuses every connection but those to `localOrigins`, such as "http://localhost:5000", which it
 * passes on to that port of 127.0.0.1.
 */
export async function startSinkhole(localOrigins: readonly string[] = []): Promise<Sinkhole> {
  const passedPorts = new Map(
    localOrigins.map((origin) => {
      const { host, port } = new URL(origin)
      return [host, Number(port)]
    }),
  )
  // The connections not passed on, by the order of their arrival.
  const refused = new Map<number, string>()
  let arrived = 0
  const openSockets = new Set<Socket>()
  const server = createServer((socket) => {
    arrived += 1
    const connection = arrived
    // Counted on arrival, so a connection that never names a destination is not lost.
    refused.set(connection, 'a connection that named no destination')
    openSockets.add(socket)
    socket.on('close', () => openSockets.delete(socket))
    // A browser that is killed resets its connections; the attempt is already counted.
    socket.on('error', () => socket.destroy())
    readDestination(socket, (target) => {
      const port = passedPorts.get(target)
      if (port === undefined) {
        refused.set(connection, target)
        socket.end(REFUSAL)
      } else {
        refused.delete(connection)
        passOn(socket, port)
      }
    })
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  return {
    port: (server.address() as AddressInfo).port,
    attempts: () => [...refused.values()],
    close: () =>
      new Promise((resolve) => {
        server.close(() => resolve())
        for (const socket of openSockets) socket.destroy()
      }),
  }
}
