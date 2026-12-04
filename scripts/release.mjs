#!/usr/bin/env node
// Publishes each publishable package whose version the npm registry does not have yet, so that a
// merge with no new version publishes nothing and a rerun after a partial publish skips the
// versions that went out.
//
//   node scripts/release.mjs check     prints the versions to publish; sets `any` for the workflow
//   node scripts/release.mjs publish   packs each of them with pnpm and publishes it with npm
import { execFileSync } from 'node:child_process'
import { appendFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PUBLISHABLE } from './check-publishable.mjs'
import { readPackages } from './read-packages.mjs'

const REGISTRY = 'https://registry.npmjs.org'

// Answers whether the registry holds this exact version. Only a 404 means "not published": any
// other failure stops the release, because guessing could skip or repeat a publish.
export async function isOnRegistry(name, version, fetchFrom = fetch) {
  const response = await fetchFrom(`${REGISTRY}/${name.replace('/', '%2F')}/${version}`)
  if (response.status === 200) return true
  if (response.status === 404) return false
  throw new Error(`registry answered ${response.status} for ${name}@${version}`)
}

// The publishable packages (name, version, folder) that `isPublished` does not know.
export async function findUnpublished(packages, isPublished) {
  const candidates = packages
    .filter(({ directory }) => PUBLISHABLE.includes(directory))
    .map(({ directory, manifest }) => ({
      name: manifest.name,
      version: manifest.version,
      directory,
    }))
  const published = await Promise.all(
    candidates.map(({ name, version }) => isPublished(name, version)),
  )
  return candidates.filter((_, index) => !published[index])
}

// `pnpm pack` builds the package and adds the repository's license. `npm publish` of that file
// is the command npm documents for trusted publishing, which signs in with the workflow's
// identity token, so no token is stored.
function publish({ name, version, directory }, repositoryRoot) {
  const packagePath = join(repositoryRoot, 'packages', directory)
  const destination = mkdtempSync(join(tmpdir(), 'release-'))
  try {
    execFileSync('pnpm', ['pack', '--pack-destination', destination], {
      cwd: packagePath,
      stdio: 'inherit',
    })
    const tarball = join(destination, `${name.replace('@', '').replace('/', '-')}-${version}.tgz`)
    execFileSync('npm', ['publish', tarball, '--access', 'public', '--provenance'], {
      stdio: 'inherit',
    })
  } finally {
    rmSync(destination, { recursive: true, force: true })
  }
}

async function main(command) {
  if (command !== 'check' && command !== 'publish')
    throw new Error('usage: release.mjs check|publish')
  const repositoryRoot = fileURLToPath(new URL('..', import.meta.url))
  const packages = readPackages(join(repositoryRoot, 'packages'))
  const pending = await findUnpublished(packages, isOnRegistry)
  const listed = pending.map(({ name, version }) => `${name}@${version}`)
  console.log(listed.length ? `to publish: ${listed.join(' ')}` : 'nothing to publish')
  if (command === 'check') {
    if (process.env.GITHUB_OUTPUT)
      appendFileSync(process.env.GITHUB_OUTPUT, `any=${pending.length > 0}\n`)
    return
  }
  for (const target of pending) {
    // Ask again just before publishing: a rerun may have published it since the first look.
    if (await isOnRegistry(target.name, target.version)) continue
    publish(target, repositoryRoot)
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main(process.argv[2]).catch((error) => {
    console.error(`release: ${error.message}`)
    process.exit(1)
  })
}
