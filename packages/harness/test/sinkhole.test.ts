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
  // It hangs up once it has received a full stop.
  const server = createServer((socket) => {
    socket.on('data', (chunk) => {
      received += chunk
      if (received.endsWith('.')) socket.end()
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

// The answer to a greeting takes 2 bytes, and the answer to a request 10.
const BOTH_ANSWERS_LENGTH = 12

/**
 * Sends `atOnce` to the sinkhole, and `afterAnswer`, if given, once the request has been answered.
 * Resolves with all that came back once the connection closes.
 */
function exchange({ port }: Sinkhole, atOnce: Buffer, afterAnswer?: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    let answer = Buffer.alloc(0)
    let isSent = false
    const socket = connect(port, '127.0.0.1', () => socket.write(atOnce))
    socket.on('data', (chunk) => {
      answer = Buffer.concat([answer, chunk])
      if (afterAnswer === undefined || isSent || answer.length < BOTH_ANSWERS_LENGTH) return
      isSent = true
      socket.write(afterAnswer)
    })
    // A connection left open would keep the sinkhole, and so the test run, alive.
    socket.setTimeout(3000, () => socket.destroy(new Error('the connection stayed open')))
    socket.on('error', reject)
    socket.on('close', () => resolve(answer))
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

test('bytes sent with the request and after its answer reach the named server', {
  timeout: 5000,
}, async () => {
  await withNamedServer(async (sinkhole, port, received) => {
    const early = Buffer.concat([socksBytes(CONNECT, port), Buffer.from('early ')])
    await exchange(sinkhole, early, Buffer.from('late.'))
    assert.equal(received(), 'early late.')
    assert.deepEqual(sinkhole.notPassedOn(), [])
  })
})

// The quiet wait compares counts, so one that fell could hide something new that came meanwhile.
test('a connection that is passed on still counts as arrived', { timeout: 5000 }, async () => {
  await withNamedServer(async (sinkhole, port) => {
    await exchange(sinkhole, Buffer.concat([socksBytes(CONNECT, port), Buffer.from('payload.')]))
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
