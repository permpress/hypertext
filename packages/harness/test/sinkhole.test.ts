import assert from 'node:assert/strict'
import { type AddressInfo, connect, createServer } from 'node:net'
import { test } from 'node:test'
import { type Sinkhole, startSinkhole } from '../src/sinkhole.ts'

const CONNECT = 1

/** A SOCKS5 greeting, then a request with this command for "127.0.0.1" and the port. */
function socksBytes(command: number, port: number): Buffer {
  const name = Buffer.from('127.0.0.1', 'latin1')
  const portBytes = Buffer.alloc(2)
  portBytes.writeUInt16BE(port)
  const request = Buffer.from([5, command, 0, 3, name.length])
  return Buffer.concat([Buffer.from([5, 1, 0]), request, name, portBytes])
}

/** Runs `use` with a sinkhole that names one local server, which keeps what it receives. */
async function withNamedServer(
  use: (sinkhole: Sinkhole, port: number, received: () => string) => Promise<void>,
) {
  let received = ''
  const server = createServer((socket) => {
    socket.on('data', (chunk) => {
      received += chunk
      socket.end()
    })
  })
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  const { port } = server.address() as AddressInfo
  const sinkhole = await startSinkhole([`http://127.0.0.1:${port}`])
  try {
    await use(sinkhole, port, () => received)
  } finally {
    await sinkhole.close()
    server.close()
  }
}

/** Sends the pieces to the sinkhole, one write each, and resolves with its answer once it closes. */
function exchange({ port }: Sinkhole, ...pieces: Buffer[]): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const answer: Buffer[] = []
    const socket = connect(port, '127.0.0.1', () => {
      for (const piece of pieces) socket.write(piece)
    })
    socket.on('data', (chunk) => answer.push(chunk))
    // A connection left open would keep the sinkhole, and so the test run, alive.
    socket.setTimeout(3000, () => socket.destroy(new Error('the connection stayed open')))
    socket.on('error', reject)
    socket.on('close', () => resolve(Buffer.concat(answer)))
  })
}

for (const origin of [
  'http://example.com:8080',
  'http://127.0.0.2:8080',
  'http://[::1]:8080',
  'ws://127.0.0.1:8080',
  'http://localhost',
  // A scheme's own port is dropped from an address, so it cannot be named.
  'http://localhost:80',
]) {
  test(`${origin} cannot be named as a local origin`, async () => {
    // A sinkhole that starts after all is closed, so that it does not keep the test run alive.
    const start = startSinkhole([origin]).then((sinkhole) => sinkhole.close())
    await assert.rejects(start, /is not a local origin/)
  })
}

test('bytes sent with and after the request reach the named server', {
  timeout: 5000,
}, async () => {
  await withNamedServer(async (sinkhole, port, received) => {
    const early = Buffer.concat([socksBytes(CONNECT, port), Buffer.from('early ')])
    await exchange(sinkhole, early)
    assert.equal(received(), 'early ')
    assert.deepEqual(sinkhole.notPassedOn(), [])
  })
})

// The quiet wait compares counts, so one that fell could hide something new that came meanwhile.
test('a connection that is passed on still counts as arrived', { timeout: 5000 }, async () => {
  await withNamedServer(async (sinkhole, port) => {
    await exchange(sinkhole, socksBytes(CONNECT, port), Buffer.from('payload'))
    assert.equal(sinkhole.arrivals(), 1)
    assert.deepEqual(sinkhole.notPassedOn(), [])
  })
})

for (const [command, name] of [
  [2, 'bind'],
  [3, 'associate UDP'],
] as const) {
  test(`a request to ${name} is refused, even for a named server`, { timeout: 5000 }, async () => {
    await withNamedServer(async (sinkhole, port, received) => {
      const bytes = Buffer.concat([socksBytes(command, port), Buffer.from('payload')])
      const answer = await exchange(sinkhole, bytes)
      // The greeting's answer, then "host unreachable".
      assert.deepEqual([...answer.subarray(0, 4)], [5, 0, 5, 4])
      assert.equal(received(), '')
      assert.deepEqual(sinkhole.notPassedOn(), [`127.0.0.1:${port}`])
    })
  })
}
