import { readdir } from 'node:fs/promises'
import { join } from 'node:path'

export async function fixtureNames(root: string): Promise<string[]> {
  const entries = await readdir(root, { withFileTypes: true })
  return entries
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort()
}

/** Regular files under a folder, as paths with forward slashes. Symbolic links are left out. */
export async function listFiles(folder: string, prefix = ''): Promise<string[]> {
  const entries = await readdir(join(folder, prefix), { withFileTypes: true })
  const found = await Promise.all(
    entries.map(async (entry) => {
      const path = prefix ? `${prefix}/${entry.name}` : entry.name
      if (entry.isDirectory()) return listFiles(folder, path)
      return entry.isFile() ? [path] : []
    }),
  )
  return found.flat()
}

/** The files a server offers for `root`, by request path. Nothing else is served. */
export async function indexFiles(root: string): Promise<Map<string, string>> {
  const index = new Map<string, string>()
  for (const name of await fixtureNames(root))
    for (const path of await listFiles(join(root, name)))
      index.set(`/${name}/${path}`, join(root, name, path))
  return index
}

/** The path an address or request names, decoded and without its query; empty if undecodable. */
export function requestPath(url: string): string {
  try {
    return decodeURIComponent(url.split('?', 1)[0] as string)
  } catch {
    return ''
  }
}
