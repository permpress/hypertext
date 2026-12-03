import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const FIXTURES_ROOT = fileURLToPath(new URL('../fixtures/', import.meta.url))

const MANIFEST_FILE = 'fixture.json'
const PLACEHOLDERS = ['{{ORIGIN_A}}', '{{ORIGIN_B}}'] as const
const FIXTURE_FIELDS = ['entry', 'routes'] as const
const EXPECTATION_FIELDS = ['text', 'resources', 'losses'] as const

// In a web page, driving Chrome, and without a browser: the routes differ in what they can keep.
export const ROUTES = ['page', 'chrome', 'static'] as const
export type Route = (typeof ROUTES)[number]

export type Origins = [string, string]

export interface Expectation {
  /** Visible text the saved file must show, in reading order. */
  text: string[]
  /** Stylesheets, images and fonts it must hold, as addresses that start with an origin placeholder. */
  resources: string[]
  /** Codes of the losses the route must report. */
  losses: string[]
}

export interface Fixture {
  name: string
  /** The page to capture, relative to the fixture folder and loaded from the first origin. */
  entry: string
  routes: Record<Route, Expectation>
}

export function fillOrigins(text: string, origins: Origins): string {
  return PLACEHOLDERS.reduce(
    (filled, placeholder, index) => filled.replaceAll(placeholder, origins[index] as string),
    text,
  )
}

async function fixtureNames(root: string): Promise<string[]> {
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

function fields<K extends string>(
  value: unknown,
  names: readonly K[],
  where: string,
): Record<K, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    throw new Error(`${where} must be an object`)
  for (const name of names)
    if (!Object.hasOwn(value, name)) throw new Error(`${where} is missing the field "${name}"`)
  for (const name of Object.keys(value))
    if (!(names as readonly string[]).includes(name))
      throw new Error(`${where} has an unknown field "${name}"`)
  return value as Record<K, unknown>
}

function strings(value: unknown, where: string): string[] {
  if (!Array.isArray(value) || !value.every((item) => typeof item === 'string' && item !== ''))
    throw new Error(`${where} must be a list of non-empty strings`)
  const repeated = value.find((item, index) => value.indexOf(item) !== index)
  if (repeated !== undefined) throw new Error(`${where} lists "${repeated}" twice`)
  return value
}

function expectation(value: unknown, where: string, served: Map<string, string>): Expectation {
  const raw = fields(value, EXPECTATION_FIELDS, where)
  const resources = strings(raw.resources, `${where}.resources`)
  for (const resource of resources) {
    const placeholder = PLACEHOLDERS.find((start) => resource.startsWith(`${start}/`))
    if (placeholder === undefined)
      throw new Error(`${where}.resources: "${resource}" must start with an origin placeholder`)
    // The index holds no dot segments, so a path that has one never matches.
    if (!served.has(requestPath(resource.slice(placeholder.length))))
      throw new Error(`${where}.resources: "${resource}" is not a served file`)
  }
  return {
    text: strings(raw.text, `${where}.text`),
    resources,
    losses: strings(raw.losses, `${where}.losses`),
  }
}

async function read(folder: string, served: Map<string, string>): Promise<Omit<Fixture, 'name'>> {
  const json: unknown = JSON.parse(await readFile(join(folder, MANIFEST_FILE), 'utf8'))
  const raw = fields(json, FIXTURE_FIELDS, 'the manifest')
  const routes = fields(raw.routes, ROUTES, 'routes')
  const { entry } = raw
  if (typeof entry !== 'string' || !(await listFiles(folder)).includes(entry))
    throw new Error(`entry ${JSON.stringify(entry)} is not a file in the fixture folder`)
  if (!entry.endsWith('.html')) throw new Error(`entry "${entry}" is not an .html file`)
  const expected = ROUTES.map(
    (route) => [route, expectation(routes[route], `routes.${route}`, served)] as const,
  )
  return { entry, routes: Object.fromEntries(expected) as Record<Route, Expectation> }
}

async function load(name: string, root: string, served: Map<string, string>): Promise<Fixture> {
  try {
    return { name, ...(await read(join(root, name), served)) }
  } catch (cause) {
    throw new Error(`fixture "${name}": ${(cause as Error).message}`, { cause })
  }
}

export async function loadManifest(name: string, root = FIXTURES_ROOT): Promise<Fixture> {
  return load(name, root, await indexFiles(root))
}

export async function loadFixtures(root = FIXTURES_ROOT): Promise<Fixture[]> {
  const [names, served] = await Promise.all([fixtureNames(root), indexFiles(root)])
  return Promise.all(names.map((name) => load(name, root, served)))
}
