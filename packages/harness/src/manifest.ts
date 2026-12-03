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
  return value
}

function expectation(value: unknown, where: string): Expectation {
  const raw = fields(value, EXPECTATION_FIELDS, where)
  const resources = strings(raw.resources, `${where}.resources`)
  for (const resource of resources)
    if (!PLACEHOLDERS.some((placeholder) => resource.startsWith(`${placeholder}/`)))
      throw new Error(`${where}.resources: "${resource}" must start with an origin placeholder`)
  return {
    text: strings(raw.text, `${where}.text`),
    resources,
    losses: strings(raw.losses, `${where}.losses`),
  }
}

async function read(folder: string): Promise<Omit<Fixture, 'name'>> {
  const json: unknown = JSON.parse(await readFile(join(folder, MANIFEST_FILE), 'utf8'))
  const raw = fields(json, FIXTURE_FIELDS, 'the manifest')
  const routes = fields(raw.routes, ROUTES, 'routes')
  const { entry } = raw
  if (typeof entry !== 'string' || !(await listFiles(folder)).includes(entry))
    throw new Error(`entry ${JSON.stringify(entry)} is not a file in the fixture folder`)
  return {
    entry,
    routes: {
      page: expectation(routes.page, 'routes.page'),
      chrome: expectation(routes.chrome, 'routes.chrome'),
      static: expectation(routes.static, 'routes.static'),
    },
  }
}

export async function loadManifest(name: string, root = FIXTURES_ROOT): Promise<Fixture> {
  try {
    return { name, ...(await read(join(root, name))) }
  } catch (cause) {
    throw new Error(`fixture "${name}": ${(cause as Error).message}`, { cause })
  }
}

export async function loadFixtures(root = FIXTURES_ROOT): Promise<Fixture[]> {
  const names = await fixtureNames(root)
  return Promise.all(names.map((name) => loadManifest(name, root)))
}
