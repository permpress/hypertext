#!/usr/bin/env node
// Dependencies point one way, so that a web page never installs server code.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

// The "Needs" column of the package table in docs/plans/packmein-v1.md, section 6.
export const NEEDS = {
  core: ['css-tree'],
  browser: ['@packmein/core'],
  html: ['@packmein/core', 'parse5'],
  cdp: ['@packmein/core', '@packmein/browser'],
  node: ['@packmein/cdp'],
  cli: ['@packmein/node'],
  workers: ['@packmein/cdp'],
  static: ['@packmein/core', '@packmein/html'],
}
const HARNESS = '@packmein/harness'
const RUNTIME = ['dependencies', 'peerDependencies', 'optionalDependencies']
const FIELDS = [...RUNTIME, 'devDependencies']
// An alias, a link or a file path can put another package behind an allowed name.
const PLAIN = /^(workspace:\*|\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?)$/

function disguised(manifest, names) {
  return FIELDS.flatMap((field) => Object.entries(manifest[field] ?? {}))
    .filter(([name, spec]) => !PLAIN.test(spec) || names.has(name) !== (spec === 'workspace:*'))
    .map(
      ([name, spec]) =>
        `${manifest.name}: ${name} must be an exact version or workspace:*, not ${spec}`,
    )
}

export function problems(packages) {
  if (!packages.length) return ['no packages were found, so nothing was checked']
  const names = new Set(packages.map(({ manifest }) => manifest.name))
  const spelled = packages.flatMap(({ manifest }) => disguised(manifest, names))
  const directed = packages.flatMap(({ directory, manifest }) => {
    const expected = `@packmein/${directory}`
    if (manifest.name !== expected) return [`packages/${directory}: name must be ${expected}`]
    if (directory === 'harness')
      return manifest.private === true ? [] : [`${HARNESS} must be private`]
    const needs = NEEDS[directory]
    if (!needs) return [`${expected}: not in the plan's package table`]
    // Development tools from outside are free; links between our own packages never are.
    const used = [
      ...RUNTIME.flatMap((field) => Object.keys(manifest[field] ?? {})),
      ...Object.keys(manifest.devDependencies ?? {}).filter((name) => names.has(name)),
    ]
    return used
      .filter((name) => !needs.includes(name))
      .map((name) => `${expected}: may not depend on ${name}`)
  })
  return [...spelled, ...directed]
}

export function readPackages(root) {
  return readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(join(root, entry.name, 'package.json')))
    .map((entry) => ({
      directory: entry.name,
      manifest: JSON.parse(readFileSync(join(root, entry.name, 'package.json'), 'utf8')),
    }))
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const found = problems(readPackages(fileURLToPath(new URL('../packages', import.meta.url))))
  for (const problem of found) console.error(`packages: ${problem}`)
  if (found.length) process.exit(1)
  console.log('package direction: ok')
}
