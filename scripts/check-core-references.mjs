#!/usr/bin/env node
// A reference directive pulls Node or browser types into a file, past the compiler settings
// that keep core runnable anywhere.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { filesUnder } from './list-files.mjs'

const DIRECTIVE = /^\s*\/\/\/\s*<reference\s/m

export function offenders(directory) {
  return filesUnder(directory)
    .filter((path) => DIRECTIVE.test(readFileSync(join(directory, path), 'utf8')))
    .sort()
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const found = offenders(fileURLToPath(new URL('../packages/core/src', import.meta.url)))
  for (const file of found) console.error(`core: reference directive in src/${file}`)
  if (found.length) process.exit(1)
  console.log('core references: ok')
}
