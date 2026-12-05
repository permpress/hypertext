import { A, B, CASES, SHARED } from './corpus.mjs'

/** Every file of the corpus, by full address. */
export function buildSite() {
  const files = new Map()
  const add = (origin, path, file) => files.set(origin + path, file)
  for (const [path, file] of Object.entries(SHARED)) add(A, path, file)
  for (const c of CASES) {
    add(A, `/p/${c.id}.html`, { type: 'text/html', body: c.html })
    for (const [path, file] of Object.entries(c.files ?? {})) add(A, path, file)
    for (const [path, file] of Object.entries(c.bfiles ?? {})) add(B, path, file)
  }
  return {
    files,
    /** What a request gets. Anything unknown is a 404, so a wrong address shows as a missing image. */
    respond(url) {
      const f = files.get(url.split('#')[0])
      if (!f) return { status: 404, headers: { 'content-type': 'text/plain' }, body: 'not found' }
      return { status: 200, headers: { 'content-type': `${f.type}; charset=utf-8`, ...(f.headers ?? {}) }, body: f.body }
    },
  }
}
