#!/usr/bin/env node
// Packs each publishable package without uploading it, so that a wrong tarball fails before a
// release: a published version number can never be used again.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { filesUnder } from './list-files.mjs'
import { readPackages } from './read-packages.mjs'

// Folders under packages/. Every other manifest, the root one included, must be private.
export const PUBLISHABLE = ['core']
// Trusted publishing refuses a package whose repository address differs from the repository
// that builds it.
const REPOSITORY_URL = 'git+https://github.com/permpress/packmein.git'
// A .ts source that is not a declaration file, which compiles to nothing.
const SOURCE = /(?<!\.d)\.ts$/
// The compiler builds test code too, so names mark what may not ship, in any letter case.
// A real source may therefore not be named these ways.
const TEST_WORD = '(tests?|testing|specs?|bench|benchmarks?|fixtures?|mocks?)'
// A file or folder named with one of those words, alone or last after a dot, underscore or
// hyphen, such as test.ts, page_spec.ts, page.fixture.ts or bench/load.ts.
const ENDS_IN_TEST_WORD = new RegExp(`(^|[/._-])${TEST_WORD}(\\.ts$|/)`, 'i')
// Such as test-helpers.ts, test_data/page.ts or Test.helpers.ts.
const TEST_PREFIX = /(^|\/)test[._-]/i
// Such as __mocks__/page.ts or __snapshots__/page.ts.
const UNDERSCORED_FOLDER = /(^|\/)__[^/]+__\//

const isTestCode = (source) =>
  [ENDS_IN_TEST_WORD, TEST_PREFIX, UNDERSCORED_FOLDER].some((pattern) => pattern.test(source))

// Everything a tarball must hold, and all it may hold: anything else packed is a fault, so test
// code and .d.ts, .mts and .cts files under src/ fail. The sources ship beside the build,
// because the source maps point at them.
function expectedFiles(sources) {
  const built = sources
    .filter((source) => SOURCE.test(source) && !isTestCode(source))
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
  const packagePath = `packages/${directory}`
  // Each rule pairs what must hold with the problem reported when it does not.
  const rules = [
    [manifest.private !== true, 'is publishable, so it may not be private'],
    [manifest.publishConfig?.access === 'public', 'needs publishConfig.access "public"'],
    [manifest.license === 'MIT', 'needs license "MIT"'],
    [manifest.repository?.url === REPOSITORY_URL, `needs repository.url ${REPOSITORY_URL}`],
    [manifest.repository?.directory === packagePath, `needs repository.directory ${packagePath}`],
  ]
  return rules.filter(([holds]) => !holds).map(([, problem]) => problem)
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

// Changesets must publish publicly and give every publishable package one shared version, which
// means one `fixed` group that names them all. A glob would also catch the private harness,
// which has no version.
function changesetProblems(changesetConfig, publishableNames) {
  const sharesOneVersion = (changesetConfig.fixed ?? []).some((group) =>
    publishableNames.every((name) => group.includes(name)),
  )
  const rules = [
    [changesetConfig.access === 'public', 'needs "access": "public"'],
    [sharesOneVersion, `needs one "fixed" group naming ${publishableNames.join(', ')}`],
  ]
  return rules
    .filter(([holds]) => !holds)
    .map(([, problem]) => `.changeset/config.json: ${problem}`)
}

// `changesetConfig` is the parsed .changeset/config.json. A publishable entry of `packages` also holds `sources`, the files under its src/, and `packed`,
// the files its tarball would hold.
export function problems({ rootManifest, changesetConfig, packages }) {
  const isListed = (entry) => PUBLISHABLE.includes(entry.directory)
  const notFound = PUBLISHABLE.filter(
    (directory) => !packages.some((entry) => entry.directory === directory),
  ).map((directory) => `packages/${directory}: listed as publishable but not found`)
  const unlisted = packages.filter((entry) => !isListed(entry)).map((entry) => entry.manifest)
  const notPrivate = [rootManifest, ...unlisted]
    .filter((manifest) => manifest.private !== true)
    .map((manifest) => `${manifest.name}: must have "private": true`)
  const faulty = packages
    .filter(isListed)
    .flatMap((entry) =>
      [...manifestProblems(entry.directory, entry.manifest), ...fileProblems(entry)].map(
        (problem) => `${entry.manifest.name}: ${problem}`,
      ),
    )
  const publishableNames = packages.filter(isListed).map((entry) => entry.manifest.name)
  return [
    ...notFound,
    ...notPrivate,
    ...faulty,
    ...changesetProblems(changesetConfig, publishableNames),
  ]
}

// A dry run of `pack` stays on this machine. It runs the package's build first, as publishing does.
export function dryRunPack(packagePath) {
  const output = execFileSync('pnpm', ['pack', '--dry-run', '--json'], {
    cwd: packagePath,
    encoding: 'utf8',
  })
  // What the build prints comes first on the same output. The result starts at the last line
  // that holds only an opening brace.
  const lines = output.split('\n')
  const result = lines.slice(lines.lastIndexOf('{')).join('\n')
  return JSON.parse(result).files.map(({ path }) => path)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const repositoryRoot = fileURLToPath(new URL('..', import.meta.url))
  const packages = readPackages(join(repositoryRoot, 'packages')).map((entry) => {
    if (!PUBLISHABLE.includes(entry.directory)) return entry
    const packagePath = join(repositoryRoot, 'packages', entry.directory)
    const srcPath = join(packagePath, 'src')
    return { ...entry, sources: filesUnder(srcPath), packed: dryRunPack(packagePath) }
  })
  const rootManifest = JSON.parse(readFileSync(join(repositoryRoot, 'package.json'), 'utf8'))
  const changesetConfig = JSON.parse(
    readFileSync(join(repositoryRoot, '.changeset', 'config.json'), 'utf8'),
  )
  const found = problems({ rootManifest, changesetConfig, packages })
  for (const problem of found) console.error(`publishable: ${problem}`)
  if (found.length) process.exit(1)
  console.log('publishable packages: ok')
}
