#!/usr/bin/env node
// Every installed dependency, development ones included, must carry a license the owner allows.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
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
    return ALLOWED.has(token)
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

function exceptionProblems(exception, today) {
  const name = exception.package ?? '(unnamed)'
  const missing = ['package', 'license', 'ownerYes', 'reason', 'reviewBy'].filter(
    (field) => !filled(exception[field]),
  )
  if (missing.length) return [`exception for ${name}: missing ${missing.join(', ')}`]
  if (!isDate(exception.reviewBy)) return [`exception for ${name}: reviewBy is not a date`]
  if (exception.reviewBy < today) return [`exception for ${name}: review date has passed`]
  return []
}

export function problems({ listing, exceptions, today }) {
  const list = exceptions.flatMap((exception) => exceptionProblems(exception, today))
  const valid = exceptions.filter((exception) => !exceptionProblems(exception, today).length)
  const packages = Object.values(listing).flat()
  if (!packages.length) list.push('no dependencies were listed, so nothing was checked')
  for (const { name, license } of packages) {
    if (allows(license)) continue
    if (valid.some((exception) => exception.package === name && exception.license === license))
      continue
    list.push(`${name}: license ${license || '(none)'} is not allowed`)
  }
  return list
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = fileURLToPath(new URL('..', import.meta.url))
  const output = execFileSync('pnpm', ['licenses', 'list', '--json'], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
  })
  const found = problems({
    listing: JSON.parse(output),
    exceptions: JSON.parse(readFileSync(new URL('license-exceptions.json', import.meta.url))),
    today: new Date().toISOString().slice(0, 10),
  })
  for (const problem of found) console.error(`licenses: ${problem}`)
  if (found.length) process.exit(1)
  console.log('licenses: ok')
}
