import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

// One entry for each folder under `root` that holds a package manifest.
export function readPackages(root) {
  return readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(join(root, entry.name, 'package.json')))
    .map((entry) => ({
      directory: entry.name,
      manifest: JSON.parse(readFileSync(join(root, entry.name, 'package.json'), 'utf8')),
    }))
}
