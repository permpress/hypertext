import assert from 'node:assert/strict'
import { test } from 'node:test'
import { memorySpool, PackmeinError } from '../src/index.ts'

async function readAll(chunks: AsyncIterable<Uint8Array>): Promise<number[][]> {
  const read: number[][] = []
  for await (const chunk of chunks) read.push([...chunk])
  return read
}

test('memorySpool reads chunks back in index order, once per read', async () => {
  const spool = memorySpool()
  await spool.write('a', 0, Uint8Array.of(1, 2))
  await spool.write('a', 1, Uint8Array.of(3))
  await spool.write('b', 0, Uint8Array.of(9))
  assert.deepEqual(await readAll(spool.read('a')), [[1, 2], [3]])
  assert.deepEqual(await readAll(spool.read('a')), [[1, 2], [3]])
  assert.deepEqual(await readAll(spool.read('b')), [[9]])
})

test('memorySpool refuses a chunk out of order', async () => {
  const spool = memorySpool()
  await assert.rejects(
    spool.write('a', 1, Uint8Array.of(1)),
    (error) => error instanceof PackmeinError && error.code === 'INVALID_INPUT',
  )
})

test('memorySpool discard drops one resource and release drops all', async () => {
  const spool = memorySpool()
  await spool.write('a', 0, Uint8Array.of(1))
  await spool.write('b', 0, Uint8Array.of(2))
  await spool.discard('a')
  assert.deepEqual(await readAll(spool.read('a')), [])
  assert.deepEqual(await readAll(spool.read('b')), [[2]])
  await spool.release()
  assert.deepEqual(await readAll(spool.read('b')), [])
})
