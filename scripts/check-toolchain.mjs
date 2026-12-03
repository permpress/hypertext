#!/usr/bin/env node
// Compares installed tools with the versions pinned in .nvmrc, package.json and .bun-version.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const read = (name) =>
  readFileSync(fileURLToPath(new URL(`../${name}`, import.meta.url)), 'utf8').trim()

const version = (command) => {
  try {
    return execFileSync(command, ['--version'], { encoding: 'utf8' }).trim().replace(/^v/, '')
  } catch {
    return null
  }
}

// Corepack may append an integrity hash after a plus sign.
export const pnpmPin = (packageManager) => packageManager.split('@')[1]?.split('+')[0]

export function problems({ pins, found }) {
  const list = []
  if (pins.engines !== `>=${pins.node}`)
    list.push(`package.json engines.node ${pins.engines} does not match .nvmrc ${pins.node}`)
  if (Number(found.node.split('.')[0]) < Number(pins.node))
    list.push(`node ${found.node}: need ${pins.node} or later`)
  for (const tool of ['pnpm', 'bun']) {
    if (found[tool] === null) list.push(`missing: ${tool} ${pins[tool]}`)
    else if (found[tool] !== pins[tool]) list.push(`${tool} ${found[tool]}: need ${pins[tool]}`)
  }
  return list
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const manifest = JSON.parse(read('package.json'))
  const pins = {
    node: read('.nvmrc'),
    engines: manifest.engines.node,
    pnpm: pnpmPin(manifest.packageManager),
    bun: read('.bun-version'),
  }
  const found = { node: process.versions.node, pnpm: version('pnpm'), bun: version('bun') }
  const list = problems({ pins, found })
  for (const problem of list) console.error(`doctor: ${problem}`)
  if (list.length) process.exit(1)
  console.log('ok')
}
