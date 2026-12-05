import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { DEFAULT_FRAME_DEPTH } from '@packmein/core'
import {
  frame,
  htmlDocument,
  loadPlantedFaults,
  PLANTED_SECRET,
  POSITIONS,
  shadowTemplate,
} from '../src/planted.ts'
import { type Finding, scanFile } from '../src/scan.ts'

const SECRETS = [PLANTED_SECRET]
const files = new URL('../files/', import.meta.url)
const read = (path: string) => readFileSync(new URL(path, files))
const scan = (html: string) => scanFile(Buffer.from(html), SECRETS)

function assertReason(found: Finding[], kind: string, detail: string): void {
  assert.ok(
    found.some((finding) => finding.kind === kind && finding.detail.includes(detail)),
    `no ${kind} finding about "${detail}" in ${JSON.stringify(found)}`,
  )
}

// A scan that stalls cannot be interrupted from its own process, so inputs that once stalled it are
// scanned in a child, which is killed after the time limit. The child starts no process of its own.
const SCAN_STDIN = `import(process.env.SCAN_MODULE).then(({ scanFile }) => {
  const html = require('node:fs').readFileSync(0)
  process.stdout.write(JSON.stringify(scanFile(html)))
})`
const CHILD_TIME_LIMIT_MS = 4000

function scanInTime(html: string): Finding[] {
  const child = spawnSync(process.execPath, ['-e', SCAN_STDIN], {
    input: html,
    encoding: 'utf8',
    env: { ...process.env, SCAN_MODULE: new URL('../src/scan.ts', import.meta.url).href },
    timeout: CHILD_TIME_LIMIT_MS,
    killSignal: 'SIGKILL',
  })
  assert.equal(child.signal, null, `the scan did not finish within ${CHILD_TIME_LIMIT_MS} ms`)
  assert.equal(child.status, 0, child.stderr)
  return JSON.parse(child.stdout)
}

test('every correct file passes', () => {
  const names = readdirSync(new URL('correct/', files))
  assert.ok(names.length > 0)
  for (const name of names) assert.deepEqual(scanFile(read(`correct/${name}`), SECRETS), [], name)
})

test('every position is clean without a fault', () => {
  for (const plant of Object.values(POSITIONS)) assert.deepEqual(scan(plant('<p>text</p>')), [])
})

for (const { name, kind, detail, html } of await loadPlantedFaults()) {
  test(`finds a planted fault: ${name}`, () => {
    for (const [position, plant] of Object.entries(POSITIONS)) {
      const found = scan(plant(html))
      assertReason(found, kind, detail)
      if (position === 'in a frame' && kind !== 'secret')
        assert.ok(found.some((finding) => finding.where.includes('srcdoc')))
    }
  })
}

test('every faulty file fails for the reason in its name', () => {
  const details: Record<string, string> = {
    'load.remote-stylesheet.html': 'address not allowed',
    'unreadable.iso-2022-jp.html': 'declared encoding iso-2022-jp',
  }
  const names = readdirSync(new URL('faulty/', files)).filter((name) => name.endsWith('.html'))
  assert.deepEqual(names.sort(), Object.keys(details))
  for (const name of names)
    assertReason(scanFile(read(`faulty/${name}`)), name.split('.')[0] ?? '', details[name] ?? '')
})

test('a file that does not start by declaring UTF-8 is unreadable', () => {
  const emptyFile = htmlDocument('')
  const longProlog = emptyFile.replace('<html>', `<html class="${'a'.repeat(1100)}">`)
  for (const html of ['', `\ufeff${emptyFile}`, `<p></p>${emptyFile}`, longProlog])
    assertReason(scan(html), 'unreadable', 'does not start')
})

test('bytes that are not plain UTF-8 text are unreadable', () => {
  const emptyFile = Buffer.from(htmlDocument(''))
  const withByte = (byte: number) => Buffer.concat([emptyFile, Buffer.from([byte])])
  assertReason(scanFile(withByte(0xff)), 'unreadable', 'not valid UTF-8')
  assertReason(scanFile(withByte(0)), 'unreadable', 'control character')
})

test('a data: address that cannot be decoded is unreadable', () => {
  const image = (address: string) => htmlDocument(`<img src="${address}">`)
  assertReason(scan(image('data:image/png;base64,A')), 'unreadable', 'broken base64')
  assertReason(scan(image('data:image/png')), 'unreadable', 'without a comma')
})

test('a tag or "<" that cannot be read is a finding', () => {
  assertReason(scan(htmlDocument('<p title="x')), 'markup', 'plain form')
  assertReason(scan(htmlDocument('a < b')), 'markup', 'loose "<"')
  assertReason(scan(`${htmlDocument('')}<p`), 'markup', 'never ends')
})

test('frames nested too deeply are unreadable', () => {
  let nested = ''
  for (let depth = 0; depth < 10; depth++) nested = frame(nested)
  assertReason(scan(htmlDocument(nested)), 'unreadable', 'nested too deeply')
})

test('an image in the deepest frame the packer writes passes, and a data: address one frame deeper is unreadable', () => {
  const image = '<img src="data:image/png;base64,iVBO">'
  const nestedBelowTop = (levels: number) => {
    let document = htmlDocument(image)
    for (let depth = 0; depth < levels; depth++) document = htmlDocument(frame(document))
    return document
  }
  assert.deepEqual(scan(nestedBelowTop(DEFAULT_FRAME_DEPTH)), [])
  assertReason(scan(nestedBelowTop(DEFAULT_FRAME_DEPTH + 1)), 'unreadable', 'nested too deeply')
})

test('CSS that never ends is reported without delay', () => {
  const long = 'a'.repeat(5000)
  for (const open of [`content:"${long}\n`, `content:'${long}`, `content:"${'\\a'.repeat(2500)}\n`])
    assertReason(
      scanInTime(htmlDocument(`<style>p{${open}</style>`)),
      'unreadable',
      'CSS that cannot be read',
    )
  const spaces = ' '.repeat(100_000)
  for (const open of [long, spaces, '\\41 '.repeat(1000), `${'\\411111'.repeat(700)} x`])
    assertReason(
      scanInTime(htmlDocument(`<style>p{background:url(${open}</style>`)),
      'unreadable',
      'url()',
    )
})

test('deeply nested CSS parentheses are read without delay', () => {
  const depth = 200_000
  for (const css of [`${'('.repeat(depth)}${'""'.repeat(depth)}`, 'var('.repeat(depth)])
    assert.deepEqual(scanInTime(htmlDocument(`<style>${css}</style>`)), [])
})

test('a string deep inside a function that loads is still an address', () => {
  const css = (inner: string) => htmlDocument(`<style>p{b:image-set(((${inner})) 1x)}</style>`)
  assertReason(scan(css('"a.png"')), 'load', 'address not allowed')
  assert.deepEqual(scan(css('type("image/png")')), [])
})

test('a document declares its encoding once', () => {
  assertReason(scan(htmlDocument('<meta charset="utf-8">')), 'unreadable', 'charset')
})

test('a secret encoded more often than the scan decodes is not passed', () => {
  const deep = `<p title="%${'25'.repeat(100)}41">x</p>`
  assertReason(scan(htmlDocument(deep)), 'unreadable', 'percent-encoded too many times')
})

const LOOKUPS_OFF = '<meta http-equiv="x-dns-prefetch-control" content="off">'
const withHead = (head: string, body: string) =>
  htmlDocument(body).replace('</head>', `${head}</head>`)

test('a frame may not use a bare fragment in an address attribute', () => {
  const link = (address: string) => `<p id="t"><a href="${address}">x</a></p>`
  assert.deepEqual(scan(htmlDocument(link('#t'))), [])
  assert.deepEqual(scan(htmlDocument(frame(htmlDocument(link('about:srcdoc#t'))))), [])
  const faults = [
    link('#t'),
    shadowTemplate(link('#t')),
    '<svg><a xlink:href=" #t">x</a></svg>',
    '<math><mi href="#t">x</mi></math>',
    '<img src="#t">',
    '<img srcset="#t 1x">',
    '<iframe sandbox="" src="#t"></iframe>',
    '<link rel="stylesheet" href="#t">',
  ]
  for (const fault of faults)
    assertReason(scan(htmlDocument(frame(htmlDocument(fault)))), 'load', 'bare fragment in a frame')
})

test('CSS in a frame may refer to a bare fragment', () => {
  const css = '<style>p{fill:url(#t)}</style><svg><rect fill="url(#t)"/></svg>'
  assert.deepEqual(scan(htmlDocument(frame(htmlDocument(css)))), [])
})

test('a document with web links turns name lookups off in its head', () => {
  const web = '<a href="https://example.invalid/">x</a>'
  assert.deepEqual(scan(withHead(LOOKUPS_OFF, web)), [])
  assert.deepEqual(scan(withHead(LOOKUPS_OFF, frame(withHead(LOOKUPS_OFF, web)))), [])
  const without = [
    htmlDocument(web),
    htmlDocument(web.replace('https:', 'HTTP:')),
    withHead(LOOKUPS_OFF, frame(htmlDocument(web))),
    withHead('', LOOKUPS_OFF + web),
    withHead(`x${LOOKUPS_OFF}`, web),
    withHead(`<template>${LOOKUPS_OFF}</template>`, web),
    ...['&nbsp;', '\u00a0', '\u3000', '</br>', '</body>', '</html>'].map((headEnd) =>
      withHead(headEnd + LOOKUPS_OFF, web),
    ),
  ]
  for (const html of without) assertReason(scan(html), 'load', 'name lookups')
})

test('a long run inside an address is trimmed without delay', () => {
  const spaces = ' '.repeat(1_000_000)
  assert.deepEqual(scanInTime(htmlDocument(`<img src=" #a${spaces}b ">`)), [])
  const commas = ','.repeat(1_000_000)
  assert.deepEqual(scanInTime(htmlDocument(`<img srcset="#a${commas}b 1x">`)), [])
})

test('a refused character reference is named as written', () => {
  for (const written of ['&copy;', '&amp', '&#X41;'])
    assertReason(scan(htmlDocument(`<p>${written} x</p>`)), 'markup', `not accepted: ${written}`)
})

test('an empty secret is refused', () => {
  assert.throws(() => scanFile(Buffer.from(htmlDocument('')), ['']), /empty secret/)
})
