#!/usr/bin/env node
// A reference directive pulls Node or browser types into a file, past the compiler settings
// that keep core runnable anywhere.
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const DIRECTIVE = /^\s*\/\/\/\s*<reference\s/m

export function offenders(directory) {
  return readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .filter((path) => DIRECTIVE.test(readFileSync(path, 'utf8')))
    .map((path) => relative(directory, path))
    .sort()
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const found = offenders(fileURLToPath(new URL('../packages/core/src', import.meta.url)))
  for (const file of found) console.error(`core: reference directive in src/${file}`)
  if (found.length) process.exit(1)
  console.log('core references: ok')
}
