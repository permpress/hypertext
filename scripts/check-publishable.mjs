#!/usr/bin/env node
// Packs each publishable package without uploading it, so that a wrong tarball fails before a
// release: a published version number can never be used again.
import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { readPackages } from './check-package-direction.mjs'

// Folders under packages/. Every other manifest, the root one included, must be private.
export const PUBLISHABLE = ['core']
// Trusted publishing refuses a package whose repository address differs from the building one.
const REPOSITORY = 'git+https://github.com/permpress/packmein.git'
// A declaration file compiles to nothing, and .mts and .cts sources are not expected either.
const SOURCE = /(?<!\.d)\.ts$/
// The compiler builds these too, but they serve tests and benchmarks, so none may ship.
const TEST_FILE = /\.(test|spec|bench)\.ts$|(^|\/)test-/
const TEST_FOLDER = /(^|\/)(tests?|fixtures|__[^/]+__)\//

// The sources ship beside the build, because the source maps point at them.
function expectedFiles(sources) {
  const built = sources
    .filter((source) => SOURCE.test(source))
    .filter((source) => !TEST_FILE.test(source) && !TEST_FOLDER.test(source))
    .flatMap((source) => {
      const stem = source.slice(0, -'.ts'.length)
      return [`src/${source}`, `dist/${stem}.js`, `dist/${stem}.js.map`, `dist/${stem}.d.ts`]
    })
  return ['package.json', 'README.md', 'LICENSE', ...built]
}

function exportTargets(exports) {
  if (typeof exports === 'string') return [exports]
  return Object.values(exports ?? {}).flatMap(exportTargets)
}

function manifestProblems(directory, manifest) {
  const rules = [
    [manifest.private !== true, 'is publishable, so it may not be private'],
    [manifest.publishConfig?.access === 'public', 'needs publishConfig.access "public"'],
    [manifest.license === 'MIT', 'needs license "MIT"'],
    [manifest.repository?.url === REPOSITORY, `needs repository.url ${REPOSITORY}`],
    [
      manifest.repository?.directory === `packages/${directory}`,
      `needs repository.directory packages/${directory}`,
    ],
  ]
  return rules.filter(([holds]) => !holds).map(([, rule]) => rule)
}

function fileProblems({ manifest, sources, packed }) {
  const expected = expectedFiles(sources)
  return [
    ...expected.filter((file) => !packed.includes(file)).map((file) => `not packed: ${file}`),
    ...packed
      .filter((file) => !expected.includes(file))
      .map((file) => `should not be packed: ${file}`),
    ...exportTargets(manifest.exports)
      .filter((target) => !packed.includes(target.replace(/^\.\//, '')))
      .map((target) => `exports ${target}, which is not packed`),
  ]
}

// A publishable entry of `packages` also holds `sources`, the files under its src/, and `packed`,
// the files its tarball would hold.
export function problems({ root, packages }) {
  const isListed = (entry) => PUBLISHABLE.includes(entry.directory)
  const notFound = PUBLISHABLE.filter(
    (directory) => !packages.some((entry) => entry.directory === directory),
  ).map((directory) => `packages/${directory}: listed as publishable but not found`)
  const unlisted = packages.filter((entry) => !isListed(entry)).map((entry) => entry.manifest)
  const notPrivate = [root, ...unlisted]
    .filter((manifest) => manifest.private !== true)
    .map((manifest) => `${manifest.name}: must have "private": true`)
  const faulty = packages
    .filter(isListed)
    .flatMap((entry) =>
      [...manifestProblems(entry.directory, entry.manifest), ...fileProblems(entry)].map(
        (problem) => `${entry.manifest.name}: ${problem}`,
      ),
    )
  return [...notFound, ...notPrivate, ...faulty]
}

function sourceFiles(directory) {
  return readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(directory, join(entry.parentPath, entry.name)))
}

// A dry run of `pack` stays on this machine. It runs the package's build first, as publishing does.
function packedFiles(directory) {
  const output = execFileSync('pnpm', ['pack', '--dry-run', '--json'], {
    cwd: directory,
    encoding: 'utf8',
  })
  return JSON.parse(output).files.map(({ path }) => path)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const repository = fileURLToPath(new URL('..', import.meta.url))
  const packages = readPackages(join(repository, 'packages')).map((entry) => {
    if (!PUBLISHABLE.includes(entry.directory)) return entry
    const directory = join(repository, 'packages', entry.directory)
    return {
      ...entry,
      sources: sourceFiles(join(directory, 'src')),
      packed: packedFiles(directory),
    }
  })
  const root = JSON.parse(readFileSync(join(repository, 'package.json'), 'utf8'))
  const found = problems({ root, packages })
  for (const problem of found) console.error(`publishable: ${problem}`)
  if (found.length) process.exit(1)
  console.log('publishable packages: ok')
}
