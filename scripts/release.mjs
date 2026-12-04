#!/usr/bin/env node
// Releases the publishable packages whose version this push set and the npm registry lacks, so a
// merge with no new version publishes nothing and a rerun after a partial publish skips the
// versions that went out. The workflow runs it in three jobs, so that the job that holds the
// publish identity token never runs the repository's dependencies or tests, and the job that packs
// never runs the tests or their downloads:
//
//   node scripts/release.mjs plan <folder>      test and build jobs: lists what is to be published
//                                               and sets the workflow output `any`, before any build
//   node scripts/release.mjs pack <folder>      build job: packs the listed packages
//   node scripts/release.mjs publish <folder>   publish job: publishes those tarballs
//
// `plan` reads BEFORE, the commit the push replaced, from the environment.
import { execFileSync } from 'node:child_process'
import { appendFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PUBLISHABLE } from './check-publishable.mjs'
import { readPackages } from './read-packages.mjs'

const REGISTRY = 'https://registry.npmjs.org'
const PLAN_FILE = 'plan.json'
const PLAIN_VERSION = /^(\d+)\.(\d+)\.(\d+)$/

const encodedName = (name) => name.replace('/', '%2F')

// Asks the registry for a fresh answer: a cached 404 for a version published a moment ago would
// make a rerun try to publish it again.
const askRegistry = (path, fetchFrom) =>
  fetchFrom(`${REGISTRY}/${path}`, { headers: { 'cache-control': 'no-cache' } })

// Answers whether the registry holds this exact version. Only a 404 means "not published": any
// other failure stops the release, because guessing could skip or repeat a publish.
export async function isOnRegistry(name, version, fetchFrom = fetch) {
  const response = await askRegistry(`${encodedName(name)}/${version}`, fetchFrom)
  if (response.status === 200) return true
  if (response.status === 404) return false
  throw new Error(`registry answered ${response.status} for ${name}@${version}`)
}

// The version npm installs by default, or undefined for a package the registry does not know.
export async function latestOnRegistry(name, fetchFrom = fetch) {
  const response = await askRegistry(encodedName(name), fetchFrom)
  if (response.status === 404) return undefined
  if (response.status !== 200) throw new Error(`registry answered ${response.status} for ${name}`)
  return (await response.json())['dist-tags']?.latest
}

function parsePlainVersion(version) {
  const match = PLAIN_VERSION.exec(version ?? '')
  if (!match) throw new Error(`"${version}" is not a plain x.y.z version`)
  return match.slice(1).map(Number)
}

// Whether `version` is lower than `other`. A release does not use pre-release versions yet.
export function isOlder(version, other) {
  const [mine, theirs] = [parsePlainVersion(version), parsePlainVersion(other)]
  const firstDifference = mine.findIndex((part, index) => part !== theirs[index])
  return firstDifference !== -1 && mine[firstDifference] < theirs[firstDifference]
}

// The publishable packages (name, version, folder), reading versions from `packages`.
function candidatesIn(packages) {
  return packages
    .filter(({ directory }) => PUBLISHABLE.includes(directory))
    .map(({ directory, manifest }) => ({
      name: manifest.name,
      version: manifest.version,
      directory,
    }))
}

// The candidates to publish: the registry lacks their version, and this push set it. Another
// unpublished version is left alone, because publishing it from a later commit would ship
// changes its changelog does not list. `versionBefore` gives a candidate's version in the commit
// the push replaced, or undefined when that commit is not known.
export async function findToPublish({ packages, isPublished, versionBefore, warn = () => {} }) {
  const candidates = candidatesIn(packages)
  const published = await Promise.all(
    candidates.map(({ name, version }) => isPublished(name, version)),
  )
  return candidates.filter((candidate, index) => {
    if (published[index]) return false
    const wasSetBefore = versionBefore(candidate) === candidate.version
    if (wasSetBefore)
      warn(
        `${candidate.name}@${candidate.version} is not on the registry but was set by an earlier push: rerun that push's release run`,
      )
    return !wasSetBefore
  })
}

// Refuses to publish below what npm installs by default, which would move `latest` backwards.
export async function refuseOlderThanLatest(targets, getLatest) {
  for (const { name, version } of targets) {
    const latest = await getLatest(name)
    if (latest && isOlder(version, latest))
      throw new Error(`${name}@${version} is older than ${latest}, the version npm installs`)
  }
}

function versionBeforeFromGit(before) {
  return ({ directory }) => {
    try {
      const manifest = execFileSync(
        'git',
        ['show', `${before}:packages/${directory}/package.json`],
        {
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'ignore'],
        },
      )
      return JSON.parse(manifest).version
    } catch {
      return undefined
    }
  }
}

// Each package is packed into a folder of its own, so that the one tarball in it is the package's,
// whatever name pnpm gives it.
function packTarball({ name, version, directory }, repositoryRoot, folder) {
  const destination = join(folder, directory)
  // `pnpm pack` builds the package and adds the repository's license.
  execFileSync('pnpm', ['pack', '--pack-destination', destination], {
    cwd: join(repositoryRoot, 'packages', directory),
    stdio: 'inherit',
  })
  const [tarball] = readdirSync(destination)
  return { name, version, file: join(directory, tarball) }
}

async function plan(folder, repositoryRoot) {
  const packages = readPackages(join(repositoryRoot, 'packages'))
  const targets = await findToPublish({
    packages,
    isPublished: isOnRegistry,
    versionBefore: versionBeforeFromGit(process.env.BEFORE),
    warn: (message) => console.log(`::warning::${message}`),
  })
  await refuseOlderThanLatest(targets, latestOnRegistry)
  mkdirSync(folder, { recursive: true })
  writeFileSync(join(folder, PLAN_FILE), JSON.stringify(targets))
  const listed = targets.map(({ name, version }) => `${name}@${version}`)
  console.log(listed.length ? `to publish: ${listed.join(' ')}` : 'nothing to publish')
  if (process.env.GITHUB_OUTPUT)
    appendFileSync(process.env.GITHUB_OUTPUT, `any=${targets.length > 0}\n`)
}

function pack(folder, repositoryRoot) {
  const targets = JSON.parse(readFileSync(join(folder, PLAN_FILE), 'utf8'))
  const packed = targets.map((target) => packTarball(target, repositoryRoot, folder))
  writeFileSync(join(folder, PLAN_FILE), JSON.stringify(packed))
}

// `npm publish` of a tarball is the command npm documents for trusted publishing, which signs in
// with the workflow's identity token, so no token is stored.
// Publishes each planned tarball whose version the registry still lacks. It asks again just
// before each one, because a rerun may have published it since the build job looked.
export async function publishMissing(plan, isPublished, publishOne) {
  for (const target of plan) {
    if (!(await isPublished(target.name, target.version))) publishOne(target)
  }
}

async function publish(folder) {
  const plan = JSON.parse(readFileSync(join(folder, PLAN_FILE), 'utf8'))
  await publishMissing(plan, isOnRegistry, ({ file }) =>
    execFileSync('npm', ['publish', join(folder, file), '--access', 'public', '--provenance'], {
      stdio: 'inherit',
    }),
  )
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [command, folder] = process.argv.slice(2)
  const repositoryRoot = fileURLToPath(new URL('..', import.meta.url))
  const run = {
    plan: () => plan(folder, repositoryRoot),
    pack: async () => pack(folder, repositoryRoot),
    publish: () => publish(folder),
  }[command]
  if (!run || !folder) {
    console.error('usage: release.mjs plan|pack|publish <folder>')
    process.exit(1)
  }
  run().catch((error) => {
    console.error(`release: ${error.message}`)
    process.exit(1)
  })
}
