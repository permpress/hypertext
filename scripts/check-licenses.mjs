#!/usr/bin/env node
// Every installed dependency, development ones included, must carry a license the owner allows.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const ALLOWED = new Set([
  'MIT',
  'ISC',
  'BSD-2-Clause',
  'BSD-3-Clause',
  'Apache-2.0',
  '0BSD',
  'CC0-1.0',
  'BlueOak-1.0.0',
])

// Reads an SPDX expression: AND binds tighter than OR, one allowed side of OR is enough,
// and anything unreadable is refused.
export function allows(expression) {
  const tokens = String(expression).match(/[()]|[^\s()]+/g) ?? []
  let at = 0
  let readable = tokens.length > 0
  const atom = () => {
    const token = tokens[at++]
    if (token === '(') {
      const inner = either()
      if (tokens[at++] !== ')') readable = false
      return inner
    }
    if (token === undefined || [')', 'AND', 'OR', 'WITH'].includes(token)) readable = false
    // A license with an added exception is a different license, which the list does not name.
    if (tokens[at] !== 'WITH') return ALLOWED.has(token)
    if (tokens[++at] === undefined) readable = false
    at++
    return false
  }
  const both = () => {
    let result = atom()
    while (tokens[at] === 'AND') {
      at++
      result = atom() && result
    }
    return result
  }
  const either = () => {
    let result = both()
    while (tokens[at] === 'OR') {
      at++
      result = both() || result
    }
    return result
  }
  const result = either()
  return readable && at === tokens.length && result
}

const filled = (value) => typeof value === 'string' && value.trim() !== ''
const isDate = (value) =>
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  !Number.isNaN(Date.parse(value)) &&
  new Date(value).toISOString().startsWith(value)

const yearAfter = (day) => `${Number(day.slice(0, 4)) + 1}${day.slice(4)}`

function exceptionProblem(exception, today) {
  const missing = ['package', 'version', 'license', 'ownerYes', 'reason', 'reviewBy'].filter(
    (field) => !filled(exception[field]),
  )
  if (missing.length) return `missing ${missing.join(', ')}`
  if (!isDate(exception.reviewBy)) return 'reviewBy is not a date'
  if (exception.reviewBy < today) return 'review date has passed'
  if (exception.reviewBy > yearAfter(today)) return 'review date is more than a year away'
  return null
}

const covers = (exception, { name, version, license }) =>
  exception.package === name && exception.version === version && exception.license === license

// `installed` holds one entry for each installed version, with the license its manifest declares.
export function problems({ installed, exceptions, today }) {
  const list = []
  const valid = []
  for (const exception of exceptions) {
    const problem = exceptionProblem(exception, today)
    if (problem) list.push(`exception for ${exception.package ?? '(unnamed)'}: ${problem}`)
    else if (installed.some((entry) => covers(exception, entry))) valid.push(exception)
    else list.push(`exception for ${exception.package}: nothing installed matches it, so remove it`)
  }
  if (!installed.length) list.push('no dependencies were listed, so nothing was checked')
  for (const entry of installed) {
    if (allows(entry.license) || valid.some((exception) => covers(exception, entry))) continue
    list.push(`${entry.name}@${entry.version}: license ${entry.license} is not allowed`)
  }
  return list
}

// pnpm guesses a license from a LICENSE file when a manifest declares none, so read the manifest.
export function declared(path) {
  const { version, license } = JSON.parse(readFileSync(join(path, 'package.json'), 'utf8'))
  return { version, license: typeof license === 'string' && license.trim() ? license : '(none)' }
}

export function installedPackages(root) {
  // Without --recursive, pnpm lists the root package's dependencies only.
  const output = execFileSync('pnpm', ['--recursive', 'licenses', 'list', '--json'], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
  })
  return Object.values(JSON.parse(output))
    .flat()
    .flatMap(({ name, paths }) => paths.map((path) => ({ name, ...declared(path) })))
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const found = problems({
    installed: installedPackages(fileURLToPath(new URL('..', import.meta.url))),
    exceptions: JSON.parse(readFileSync(new URL('license-exceptions.json', import.meta.url))),
    today: new Date().toISOString().slice(0, 10),
  })
  for (const problem of found) console.error(`licenses: ${problem}`)
  if (found.length) process.exit(1)
  console.log('licenses: ok')
}
