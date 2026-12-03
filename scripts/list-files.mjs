import { readdirSync } from 'node:fs'
import { join, relative } from 'node:path'

// Every file below `directory`, at any depth, as a path relative to it.
export function filesUnder(directory) {
  return readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(directory, join(entry.parentPath, entry.name)))
}
