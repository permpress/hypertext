import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { offenders } from '../check-core-references.mjs'

test('type and library reference directives are found, in nested files too', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'core-references-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  mkdirSync(join(root, 'nested'))
  writeFileSync(join(root, 'clean.ts'), 'export const text = "<reference types>"\n')
  writeFileSync(join(root, 'node.ts'), '/// <reference types="node" />\nexport const a = 1\n')
  writeFileSync(join(root, 'nested/dom.ts'), '// first\n  /// <reference lib="dom" />\n')
  assert.deepEqual(offenders(root), ['nested/dom.ts', 'node.ts'])
})
