import { open, mkdir } from 'node:fs/promises'
import { createReadStream } from 'node:fs'
import { join } from 'node:path'

export async function fileSpool(dir) {
  await mkdir(dir, { recursive: true })
  return {
    async writer(key) {
      const f = await open(join(dir, key), 'w')
      return { write: (b) => f.write(b), close: () => f.close() }
    },
    read: (key) => createReadStream(join(dir, key), { highWaterMark: 256 * 1024 }),
  }
}
