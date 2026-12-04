// Inserts encoded bytes into a checked skeleton, and checks the result against it. Only the bytes of
// each placeholder change; everything else must equal the skeleton. Resources are files, read in
// chunks, so memory does not grow with their size.
import { createReadStream } from 'node:fs'
import { open } from 'node:fs/promises'
import { MAGIC } from './form.mjs'

const CHUNK = 3 * 65536 // a multiple of 3, so that each full chunk encodes with no padding

/**
 * Where each placeholder starts and ends in the skeleton, in file order. A placeholder runs to the
 * end of its digits: "PM-<nonce>-1" is a prefix of "PM-<nonce>-10", so a plain search is wrong.
 */
export function slotRanges(skeleton, manifest) {
  const prefix = Buffer.from(`PM-${manifest.nonce}-`)
  const ranges = []
  for (let at = skeleton.indexOf(prefix); at >= 0; at = skeleton.indexOf(prefix, at + 1)) {
    let end = at + prefix.length
    while (skeleton[end] >= 0x30 && skeleton[end] <= 0x39) end += 1
    if (Number(skeleton.toString('latin1', at + prefix.length, end)) !== ranges.length) throw new Error(`placeholder ${ranges.length} is missing, repeated or out of order`)
    ranges.push({ start: at, end })
  }
  if (ranges.length !== manifest.slots.length) throw new Error(`${ranges.length} placeholders in the file, ${manifest.slots.length} in the manifest`)
  return ranges
}

async function* encoded(path, length) {
  let left = length
  const stream = createReadStream(path, { highWaterMark: CHUNK })
  let held = Buffer.alloc(0)
  for await (const chunk of stream) {
    held = held.length ? Buffer.concat([held, chunk]) : chunk
    const whole = held.length - (held.length % 3)
    if (whole > 0) yield Buffer.from(held.subarray(0, whole).toString('base64'))
    held = held.subarray(whole)
    left -= chunk.length
  }
  if (held.length) yield Buffer.from(held.toString('base64'))
  if (left !== 0) throw new Error('resource changed size while it was read')
}

/** Every byte the final file must hold, as chunks. `resources[id]` is { path, length }. */
export async function* expectedFinal(skeleton, manifest, resources) {
  let at = 0
  const ranges = slotRanges(skeleton, manifest)
  for (const [index, { start, end }] of ranges.entries()) {
    yield skeleton.subarray(at, start)
    const { resource } = manifest.slots[index]
    yield* encoded(resources[resource].path, resources[resource].length)
    at = end
  }
  yield skeleton.subarray(at)
}

/** Refuses a resource that is not what its slot declares: the size, and the first bytes of its type. */
async function checkResources(manifest, resources) {
  for (const slot of manifest.slots) {
    const { path, length } = resources[slot.resource]
    const file = await open(path)
    try {
      // Zero-filled, so that a short file fails the type's check rather than the read.
      const head = Buffer.alloc(16)
      await file.read(head, 0, 16, 0)
      if ((await file.stat()).size !== length) throw new Error(`resource ${slot.resource}: size differs from the manifest`)
      if (!MAGIC[slot.mime]?.(head)) throw new Error(`resource ${slot.resource}: bytes do not look like ${slot.mime}`)
    } finally {
      await file.close()
    }
  }
}

export async function writeFinal(skeleton, manifest, resources, outPath, { checkMagic = true } = {}) {
  if (checkMagic) await checkResources(manifest, resources)
  const out = await open(outPath, 'w')
  try {
    for await (const chunk of expectedFinal(skeleton, manifest, resources)) await out.write(chunk)
  } finally {
    await out.close()
  }
}

/** True when the file at `finalPath` is the skeleton with exactly each resource's encoding at its placeholder. */
export async function verifyInsertion(skeleton, manifest, resources, finalPath) {
  const file = await open(finalPath)
  try {
    let position = 0
    let pending = Buffer.alloc(0)
    const read = async (want) => {
      if (pending.length < want) {
        const buffer = Buffer.alloc(want - pending.length)
        const { bytesRead } = await file.read(buffer, 0, buffer.length, position)
        position += bytesRead
        pending = Buffer.concat([pending, buffer.subarray(0, bytesRead)])
      }
      return pending.length >= want
    }
    for await (const expected of expectedFinal(skeleton, manifest, resources)) {
      for (let at = 0; at < expected.length; at += 1 << 20) {
        const part = expected.subarray(at, at + (1 << 20))
        if (!(await read(part.length)) || !pending.subarray(0, part.length).equals(part)) return false
        pending = pending.subarray(part.length)
      }
    }
    return !(await read(1))
  } finally {
    await file.close()
  }
}
