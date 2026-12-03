import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { type Finding, type FindingKind, scanFile } from '../src/scan.ts'

// Not a real credential: tests plant it and expect the scan to find it.
const SECRETS = ['FAKE-SECRET-not-a-password']
const files = new URL('../files/', import.meta.url)
const read = (path: string) => readFileSync(new URL(path, files))
const scan = (html: string) => scanFile(Buffer.from(html), SECRETS)

const shell = (body: string) =>
  `<!doctype html><html><head><meta charset="utf-8"></head><body>${body}</body></html>`
const attributeValue = (text: string) => text.replaceAll('&', '&amp;').replaceAll('"', '&quot;')
const POSITIONS = {
  'at the top': (fault: string) => shell(fault),
  'in a frame': (fault: string) =>
    shell(`<iframe sandbox="" srcdoc="${attributeValue(shell(fault))}"></iframe>`),
  'in a shadow template': (fault: string) =>
    shell(`<div><template shadowrootmode="open">${fault}</template></div>`),
}

function assertReason(found: Finding[], kind: string, detail: string): void {
  assert.ok(
    found.some((finding) => finding.kind === kind && finding.detail.includes(detail)),
    `no ${kind} finding about "${detail}" in ${JSON.stringify(found)}`,
  )
}

test('every correct file passes', () => {
  const names = readdirSync(new URL('correct/', files))
  assert.ok(names.length > 0)
  for (const name of names) assert.deepEqual(scanFile(read(`correct/${name}`), SECRETS), [], name)
})

test('every position is clean without a fault', () => {
  for (const plant of Object.values(POSITIONS)) assert.deepEqual(scan(plant('<p>text</p>')), [])
})

const planted: Record<string, [FindingKind, string, string]> = JSON.parse(
  read('faulty/planted.json').toString(),
)
for (const [name, [kind, detail, fragment]] of Object.entries(planted)) {
  test(`finds a planted fault: ${name}`, () => {
    // {A} stands for a long run of base64 letters.
    const fault = fragment.replaceAll('{A}', 'A'.repeat(300))
    for (const [position, plant] of Object.entries(POSITIONS)) {
      const found = scan(plant(fault))
      assertReason(found, kind, detail)
      if (position === 'in a frame' && kind !== 'secret')
        assert.ok(found.some((finding) => finding.where.includes('srcdoc')))
    }
  })
}

test('every faulty file fails for the reason in its name', () => {
  const details: Record<string, string> = {
    'load.reference-before-policy.html': 'address not allowed',
    'unreadable.iso-2022-jp.html': 'declared encoding iso-2022-jp',
  }
  const names = readdirSync(new URL('faulty/', files)).filter((name) => name.endsWith('.html'))
  assert.deepEqual(names.sort(), Object.keys(details))
  for (const name of names)
    assertReason(scanFile(read(`faulty/${name}`)), name.split('.')[0] ?? '', details[name] ?? '')
})

test('input the scan cannot read is a finding', () => {
  const page = shell('')
  const cases: [Uint8Array, string][] = [
    [Buffer.alloc(0), 'does not start'],
    [Buffer.from(`﻿${page}`), 'does not start'],
    [Buffer.from(`<p></p>${page}`), 'does not start'],
    [Buffer.from(page.replace('<html>', `<html class="${'a'.repeat(1100)}">`)), 'does not start'],
    [Buffer.concat([Buffer.from(page), Buffer.from([0xff])]), 'not valid UTF-8'],
    [Buffer.from(`${page}\0`), 'control character'],
    [Buffer.from(shell('<img src="data:image/png;base64,A">')), 'broken base64'],
    [Buffer.from(shell('<img src="data:image/png">')), 'without a comma'],
  ]
  for (const [bytes, detail] of cases) assertReason(scanFile(bytes), 'unreadable', detail)
  assertReason(scan(shell('<p title="x')), 'markup', 'plain form')
  assertReason(scan(shell('a < b')), 'markup', 'loose "<"')
  assertReason(scanFile(Buffer.from(`${page}<p`)), 'markup', 'never ends')
  let nested = ''
  for (let depth = 0; depth < 10; depth++)
    nested = `<iframe sandbox="" srcdoc="${attributeValue(nested)}"></iframe>`
  assertReason(scan(shell(nested)), 'unreadable', 'nested too deeply')
})

test('an empty secret is refused', () => {
  assert.throws(() => scanFile(Buffer.from(shell('')), ['']), /empty secret/)
})
