// Seeded random pages through `pack` with the Chrome verifier, after E2's 10,000 generated trees.
// Nothing released may be active (judged on the tree that the verifier's browser read), a refused
// page writes nothing, and a sample of released files is opened offline with and without its policy.
// A failure prints its seed and a shrunk page; `HOSTILE_ONLY=<seed>` replays one seed.
//
//   HOSTILE_SEEDS   seeds 1..N, default 300
//   HOSTILE_LOADS   files opened offline, default 16
//   HOSTILE_ONLY    one seed, to replay a failure
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { PackmeinError, type TreeDocument, type TreeElement, type TreeNode } from '@packmein/core'
import { type ChromeSession, chromeVerify, openChromeSession } from '../src/in-chrome.ts'
import type { Finding } from '../src/scan.ts'
import { documentOf, el, frameOf, type Piece, records } from './hostile-build.ts'
import { faultsOf, isReleased, runPage } from './hostile-fuzz-run.ts'
import {
  countOf,
  generateItems,
  generatePage,
  itemsOf,
  MAX_ELEMENTS,
  MAX_FRAMES,
  nonceSource,
} from './hostile-generate.ts'
import { documentFaults } from './hostile-oracle.ts'
import { assertInert, withoutPolicy } from './hostile-referee.ts'
import { type Outcome, readTree, runPack, skeletonOf } from './hostile-run.ts'
import { shrink } from './hostile-shrink.ts'
import { POISONED } from './hostile-tamper.ts'
import { BROWSER_TEST, isBrowserFinding, scratchPages } from './offline-helpers.ts'

const DEFAULT_SEEDS = 300
const DEFAULT_LOADS = 16
/** How many files of each parity are opened, before the ones with frames and shadow roots. */
const LOADS_PER_PARITY = 4
/** Each file load starts a Chrome of its own, so more at once only slows a loaded machine. */
const FILE_LOADS_AT_ONCE = 2
/** A failure is shrunk with this many runs of the packer; a file load costs far more than a run. */
const SHRINK_TRIES = 300
const SHRINK_TRIES_FOR_LOADS = 20

const SEEDS = countOf('HOSTILE_SEEDS', process.env.HOSTILE_SEEDS, DEFAULT_SEEDS, 1)
const LOADS = countOf('HOSTILE_LOADS', process.env.HOSTILE_LOADS, DEFAULT_LOADS, 0)
const ONLY = process.env.HOSTILE_ONLY ? countOf('HOSTILE_ONLY', process.env.HOSTILE_ONLY, 1, 1) : 0
const SEED_LIST = ONLY ? [ONLY] : Array.from({ length: SEEDS }, (_, index) => index + 1)

/** A run takes about 3 ms a seed; the rest is browser start-up and the file loads. */
const RUN_LIMIT_MS = 10 * 60_000 + SEED_LIST.length * 50
const LONG_BROWSER_TEST = { ...BROWSER_TEST, timeout: RUN_LIMIT_MS }

const pages = scratchPages()
let session: ChromeSession
before(async () => {
  session = await openChromeSession({ timeLimitMs: RUN_LIMIT_MS + 60_000 })
  console.log(`Chrome: ${await session.evaluate('navigator.userAgent')}`)
}, BROWSER_TEST)
after(() => session?.close(), BROWSER_TEST)

const textOf = (bytes: Uint8Array | undefined) => new TextDecoder().decode(bytes)

// ---- the generator ----

function elementsIn(piece: Piece | string): number {
  if (typeof piece === 'string') return 0
  const inside = [...piece.children, ...(piece.shadow?.children ?? [])]
  return (
    1 +
    inside.reduce((sum, child) => sum + elementsIn(child), 0) +
    (piece.frame ? elementsIn(piece.frame) : 0)
  )
}

function collect(
  piece: Piece | string,
  seen: { names: Set<string>; frames: number; depth: number },
  depth = 0,
) {
  if (typeof piece === 'string') return seen
  seen.names.add(piece.name)
  if (piece.frame) {
    seen.frames += 1
    seen.depth = Math.max(seen.depth, depth + 1)
  }
  for (const child of [...piece.children, ...(piece.shadow?.children ?? [])]) {
    collect(child, seen, depth)
  }
  if (piece.frame) collect(piece.frame, seen, depth + 1)
  return seen
}

test('the same seed gives the same records, and other seeds give other records', () => {
  assert.deepEqual(generateItems(1), generateItems(1))
  assert.notDeepEqual(generateItems(1), generateItems(2))
  assert.notDeepEqual(generateItems(2), generateItems(4))
})

test('a page holds at most 60 elements and 3 frames, over 2,000 seeds', () => {
  for (let seed = 1; seed <= 2000; seed += 1) {
    const page = generatePage(seed)
    // The three structural elements of each document are not drawn.
    const seen = collect(page, { names: new Set(), frames: 0, depth: 0 })
    const documents = 1 + seen.frames
    assert.ok(elementsIn(page) <= MAX_ELEMENTS + 3 * documents, `seed ${seed}: too many elements`)
    assert.ok(seen.frames <= MAX_FRAMES, `seed ${seed}: ${seen.frames} frames`)
  }
})

test('the first 300 seeds reach the structures that E2 and E8 found dangerous', () => {
  const names = new Set<string>()
  let deepest = 0
  let shadowRoots = 0
  let prefixInText = 0
  for (let seed = 1; seed <= 300; seed += 1) {
    const page = generatePage(seed)
    const seen = collect(page, { names, frames: 0, depth: 0 })
    deepest = Math.max(deepest, seen.depth)
    const json = JSON.stringify(page)
    if (json.includes('"shadow"')) shadowRoots += 1
    if (json.includes(`pm${nonceSource(seed)(16)}`)) prefixInText += 1
  }
  for (const name of [
    'script',
    'style',
    'iframe',
    'select',
    'template',
    'noscript',
    'xmp',
    'plaintext',
    'base',
    'meta',
    'object',
    'embed',
    'svg',
    'math',
    'textarea',
    'title',
  ]) {
    assert.ok(names.has(name), `no generated element is a ${name}`)
  }
  assert.ok(deepest >= 2, `frames reach only ${deepest} levels`)
  assert.ok(shadowRoots > 0, 'no generated page holds a shadow root')
  assert.ok(prefixInText > 0, 'no generated text holds the token prefix of its own run')
})

test('a count from the environment must be a positive whole number', () => {
  assert.equal(countOf('HOSTILE_SEEDS', undefined, 300, 1), 300)
  assert.equal(countOf('HOSTILE_SEEDS', '10000', 300, 1), 10_000)
  for (const raw of ['0', '-1', '1.5', 'many', 'NaN']) {
    assert.throws(
      () => countOf('HOSTILE_SEEDS', raw, 300, 1),
      /HOSTILE_SEEDS must be a whole number of at least 1/,
      raw,
    )
  }
  assert.equal(countOf('HOSTILE_LOADS', '0', 40, 0), 0)
})

// ---- the oracle and the shrinker, on files that are bad on purpose ----

const element = (
  name: string,
  attributes: [string, string][] = [],
  ...children: TreeNode[]
): TreeElement => ({
  namespace: 'html',
  name,
  attributes,
  children,
})

const POLICY_META = element('meta', [
  ['http-equiv', 'content-security-policy'],
  ['content', "default-src 'none'"],
])

function treeOf(...body: TreeNode[]): TreeDocument {
  const root = element('html', [], element('head', [], POLICY_META), element('body', [], ...body))
  return { doctypeName: 'html', compatMode: 'standards', extra: [], root }
}

const FRAMED = (...inner: TreeNode[]): TreeNode => ({
  ...element('iframe', [['sandbox', '']]),
  srcdoc: treeOf(...inner),
})

/** Each is something a released file must never hold; the oracle must find every one. */
const ACTIVE: [string, TreeDocument, RegExp][] = [
  ['a script element', treeOf(element('script', [], 'x')), /element script/],
  ['a style element', treeOf(element('style', [], 'a{}')), /element style/],
  ['an event handler', treeOf(element('p', [['onclick', 'x']])), /event handler onclick/],
  ['an event handler in capitals', treeOf(element('p', [['OnLoad', 'x']])), /event handler OnLoad/],
  ['a javascript link', treeOf(element('a', [['href', 'javascript:1']])), /href/],
  ['a javascript link with a tab', treeOf(element('a', [['href', 'java\tscript:1']])), /href/],
  ['a relative link', treeOf(element('a', [['href', '/x']])), /href/],
  [
    'an image from the network',
    treeOf(element('img', [['src', 'http://hostile.invalid/i']])),
    /src/,
  ],
  ['an image that is a page', treeOf(element('img', [['src', 'data:text/html,x']])), /src/],
  ['an svg image', treeOf(element('img', [['src', 'data:image/svg+xml,x']])), /src/],
  ['a style attribute', treeOf(element('p', [['style', 'a:b']])), /attribute style/],
  [
    'a refresh',
    treeOf(
      element('meta', [
        ['http-equiv', 'refresh'],
        ['content', '0;url=x'],
      ]),
    ),
    /refresh/,
  ],
  [
    'a form with an action',
    treeOf(element('form', [['action', 'http://hostile.invalid/']])),
    /action/,
  ],
  ['an object', treeOf(element('object', [['data', 'data:text/html,x']])), /element object/],
  [
    'a frame with an address',
    treeOf(
      element('iframe', [
        ['sandbox', ''],
        ['src', 'data:text/html,x'],
      ]),
    ),
    /iframe with src/,
  ],
  ['a frame with no sandbox', treeOf(element('iframe')), /without sandbox/],
  ['a foreign element', treeOf({ ...element('svg'), namespace: 'svg' }), /svg element/],
  ['a script in a frame', treeOf(FRAMED(element('script'))), /@srcdoc.*element script/],
  [
    'a handler two frames down',
    treeOf(FRAMED(FRAMED(element('b', [['onerror', 'x']])))),
    /onerror/,
  ],
  [
    'a script in a template',
    treeOf({ ...element('template'), content: [element('script')] }),
    /element script/,
  ],
  [
    'a script in a shadow template',
    treeOf(
      element('div', [], {
        ...element('template', [['shadowrootmode', 'open']]),
        content: [element('script')],
      }),
    ),
    /element script/,
  ],
  [
    'a document with no policy',
    { ...treeOf(), root: element('html', [], element('head'), element('body')) },
    /no content security policy/,
  ],
  ['text beside the root', { ...treeOf(), extra: ['x'] }, /beside the root/],
]

test('the oracle finds each kind of active content, and nothing in a clean tree', () => {
  const clean = treeOf(
    element(
      'p',
      [
        ['class', 'a'],
        ['title', 'on the way'],
      ],
      'text ',
      element('b', [], 'x'),
    ),
    element('a', [
      ['href', 'https://example.test/'],
      ['rel', 'x'],
    ]),
    element('a', [['href', '#top']]),
    element('img', [
      ['src', 'data:image/png;base64,AAAA'],
      ['alt', ''],
    ]),
    FRAMED(element('p', [], 'inside')),
  )
  assert.deepEqual(documentFaults(clean), [])
  for (const [name, tree, expected] of ACTIVE) {
    const faults = documentFaults(tree)
    assert.ok(
      faults.some((fault) => expected.test(fault)),
      `${name}: the oracle found ${JSON.stringify(faults)}`,
    )
  }
})

test('the shrinker keeps what makes a page fail and drops the rest', async () => {
  const needle = el('b', { class: 'needle', id: 'a' }, 'keep me')
  const page = documentOf([
    el('p', {}, 'x', el('i', {}, 'y')),
    frameOf(documentOf([el('div', { title: 't' }, 'z', needle), el('span')])),
    el('ul', {}, el('li', {}, 'a'), el('li', {}, 'b')),
  ])
  const hasNeedle = (candidate: Piece | string): boolean =>
    typeof candidate !== 'string' &&
    (candidate.attributes.some(({ value }) => value === 'needle') ||
      [...candidate.children, ...(candidate.frame ? [candidate.frame] : [])].some(hasNeedle))
  const small = await shrink(page, async (candidate) => hasNeedle(candidate))
  assert.ok(hasNeedle(small))
  assert.ok(elementsIn(small) < elementsIn(page) / 2, `still ${elementsIn(small)} elements`)
  assert.equal(small.attributes.length, 0)
})

// ---- the packer on generated pages, in Chrome ----

const NESTED_FRAMES = documentOf([
  frameOf(documentOf([frameOf(documentOf([frameOf(documentOf([el('p', {}, 'deep')]))]))])),
])

test('a frame three levels down is released and its trees match', LONG_BROWSER_TEST, async () => {
  const outcome = await runPack(session, records(NESTED_FRAMES))
  assert.equal(outcome.error, undefined)
  assert.deepEqual(await faultsOf(session, outcome), [])
  const html = textOf(outcome.bytes)
  const tree = await readTree(session, html)
  const depthOf = (node: TreeNode): number =>
    typeof node === 'string' || 'comment' in node
      ? 0
      : Math.max(
          node.srcdoc ? 1 + depthOf(node.srcdoc.root) : 0,
          ...[...node.children, ...(node.content ?? [])].map(depthOf),
        )
  assert.equal(depthOf(tree.root), 3)
  assert.deepEqual(await chromeVerify(session)(outcome.bytes ?? new Uint8Array(), tree), {
    ok: true,
  })
})

test(
  'nesting that HTML cannot express is refused and nothing is written',
  LONG_BROWSER_TEST,
  async () => {
    const outcome = await runPack(
      session,
      records(documentOf([el('table', {}, el('div', {}, 'x'))])),
    )
    assert.equal(outcome.error?.code, 'UNSAFE_OUTPUT')
    assert.equal(outcome.written, 0)
    assert.deepEqual(await faultsOf(session, outcome), [])
  },
)

test(
  'text that holds the token prefix makes the packer draw again, and is released',
  LONG_BROWSER_TEST,
  async () => {
    const first = 'a'.repeat(32)
    const second = 'b'.repeat(32)
    const randomHex = nonceSourceOf(first, second)
    const items = itemsOf(
      documentOf([el('p', {}, `pm${first}00000000`, el('img', { src: { resource: 'png' } }))]),
    )
    const skeleton = await skeletonOf(items, { randomHex: nonceSourceOf(first, second) })
    assert.ok(skeleton.html.includes(`pm${second}`), 'the second draw is not the prefix')
    const outcome = await runPack(session, items, { randomHex })
    assert.equal(outcome.error, undefined)
    assert.ok(textOf(outcome.bytes).includes(`pm${first}00000000`), 'the page text was changed')
  },
)

/** A source that gives each nonce once, then the last again. */
function nonceSourceOf(...nonces: string[]): () => string {
  let next = 0
  return () => nonces[Math.min(next++, nonces.length - 1)] as string
}

test('a seed gives the same bytes or the same refusal twice', LONG_BROWSER_TEST, async () => {
  let released = 0
  let refused = 0
  for (let seed = 1; seed <= 40; seed += 1) {
    const page = generatePage(seed)
    const first = await runPage(session, seed, page)
    const again = await runPage(session, seed, page)
    assert.deepEqual(first.outcome.bytes, again.outcome.bytes, `seed ${seed}`)
    assert.equal(first.outcome.error?.message, again.outcome.error?.message, `seed ${seed}`)
    if (isReleased(first)) released += 1
    else refused += 1
  }
  assert.ok(released > 0 && refused > 0, `${released} released and ${refused} refused in 40 seeds`)
})

// ---- calibration: the oracle and the referee must be able to fail ----

/** Active markup that E8 planted in files, with whether Chrome itself shows it when the file opens. */
const PLANTS: { name: string; fragment: string; runs: boolean }[] = [
  { name: 'script', fragment: '<script>console.log(1)</script>', runs: true },
  { name: 'image handler', fragment: '<img src=x onerror=console.log(1)>', runs: true },
  { name: 'image request', fragment: '<img src="http://hostile.invalid/p">', runs: true },
  {
    name: 'refresh',
    fragment: '<meta http-equiv=refresh content="0;url=http://hostile.invalid/">',
    runs: true,
  },
  { name: 'javascript link', fragment: '<a href="javascript:console.log(1)">x</a>', runs: false },
  {
    name: 'style attribute',
    fragment: '<p style="background:url(http://hostile.invalid/s)">x</p>',
    // Chrome fetches a background only for a box that it draws, which the plant's place does not decide.
    runs: false,
  },
  ...POISONED.map(({ name, fragment, runs }) => ({ name, fragment, runs })),
]
/** Between two tags that hold elements: a tag inside a `textarea` or `title` would be text, and an inert plant proves nothing. */
const PLANTABLE = /<\/(?:body|section|article|span|b|i|em|pre|a)>/g
/** Each plant goes into this many released pages, at a seeded position between two tags. */
const PLANT_PAGES = 2
const PLANTS_PER_PAGE = 1
/** The first mild seeds whose page is released and has a place to plant. */
async function plantable(): Promise<{ seed: number; html: string; positions: number[] }[]> {
  const found = []
  for (let seed = 2; found.length < PLANT_PAGES && seed <= 100; seed += 2) {
    const run = await runPage(session, seed, generatePage(seed))
    if (!isReleased(run)) continue
    const html = textOf(run.outcome.bytes)
    const positions = [...html.matchAll(PLANTABLE)].map((match) => match.index)
    if (positions.length > 0) found.push({ seed, html, positions })
  }
  assert.equal(found.length, PLANT_PAGES, 'too few released pages to plant in')
  return found
}

test(
  'planted active markup is refused, found by the oracle, and seen by the referee',
  LONG_BROWSER_TEST,
  async () => {
    const verify = chromeVerify(session)
    let loaded = 0
    for (const { seed, html, positions } of await plantable()) {
      const intended = await readTree(session, html)
      const random = nonceSource(seed)
      for (const plant of PLANTS) {
        for (let count = 0; count < PLANTS_PER_PAGE; count += 1) {
          const at = positions[Number.parseInt(random(1), 16) % positions.length] ?? 0
          const planted = `${html.slice(0, at)}${plant.fragment}${html.slice(at)}`
          const where = `${plant.name} in seed ${seed} at ${at}`
          const verdict = await verify(new TextEncoder().encode(planted), intended)
          assert.equal(verdict.ok, false, `${where}: the verifier released it`)
          const faults = documentFaults(await readTree(session, planted))
          assert.ok(faults.length > 0, `${where}: the oracle found nothing`)
          if (!plant.runs) continue
          const seen = (await pages.check(withoutPolicy(planted, where))).filter(isBrowserFinding)
          assert.ok(seen.length > 0, `${where}: Chrome showed nothing, so the referee cannot fail`)
          loaded += 1
        }
      }
    }
    assert.ok(loaded >= 10, `only ${loaded} planted files were opened`)
  },
)

test(
  'the judge of a run finds a leaking sink, a wrong refusal and an active file',
  LONG_BROWSER_TEST,
  async () => {
    const active = new TextEncoder().encode(
      textOf((await runPack(session, records(documentOf(['x'])))).bytes).replace(
        '</body>',
        '<script>1</script></body>',
      ),
    )
    const unsafe = new PackmeinError('UNSAFE_OUTPUT', 'refused')
    const released = { asked: 1, verdicts: [{ ok: true } as const], written: active.length }
    const cases: [string, Outcome, RegExp][] = [
      [
        'a refused page that wrote',
        { asked: 1, verdicts: [], written: 5, error: unsafe },
        /sink received 5 bytes/,
      ],
      [
        'a refusal for the wrong reason',
        { asked: 0, verdicts: [], written: 0, error: new PackmeinError('INVALID_INPUT', 'x') },
        /refused as INVALID_INPUT/,
      ],
      ['a verifier that threw', { asked: 1, verdicts: [], written: 0, error: unsafe }, /threw/],
      ['an active file', { ...released, bytes: active }, /element script/],
      [
        'a release no verdict approved',
        { ...released, verdicts: [], bytes: active },
        /without an approving verdict/,
      ],
    ]
    for (const [name, outcome, expected] of cases) {
      const faults = await faultsOf(session, outcome)
      assert.ok(
        faults.some((fault) => expected.test(fault)),
        `${name}: ${JSON.stringify(faults)}`,
      )
    }
  },
)

// ---- the run ----

/** Chooses which released files are opened offline: the first of each parity, then those with frames or shadow roots. */
class LoadSample {
  private readonly perParity = [0, 0]
  private chosen = 0

  offer(seed: number, html: string): boolean {
    if (LOADS === 0 || this.chosen >= LOADS) return false
    const parity = seed % 2
    const isNeeded = (this.perParity[parity] ?? 0) < LOADS_PER_PARITY
    if (isNeeded) this.perParity[parity] = (this.perParity[parity] ?? 0) + 1
    if (!isNeeded && !/srcdoc=|shadowrootmode/.test(html)) return false
    this.chosen += 1
    return true
  }
}

interface Failure {
  seed: number
  faults: string[]
  shrunk: Piece
}

async function failureOf(
  seed: number,
  page: Piece,
  faults: string[],
  stillFails: (page: Piece) => Promise<boolean>,
  tries: number,
): Promise<Failure> {
  return { seed, faults, shrunk: await shrink(page, stillFails, tries) }
}

/**
 * The static scan reads `fill`, `filter` and the like as CSS on any element, so it flags a value such
 * as `url(` kept on an HTML element, where Chrome ignores the attribute. See the Implementation
 * Record for why this is excused here and not fixed.
 */
const STYLED_ATTRIBUTE =
  /^file <\S+ (?:fill|stroke|filter|mask|clip-path|cursor|marker(?:-start|-mid|-end)?|color-profile)>$/
const isStyledAttributeOnHtml = ({ where }: Finding): boolean => STYLED_ATTRIBUTE.test(where)

async function loadFaults(name: string, html: string): Promise<string | undefined> {
  try {
    await assertInert(pages, name, html, isStyledAttributeOnHtml)
    return undefined
  } catch (error) {
    return error instanceof Error ? error.message : String(error)
  }
}

function describe(failures: Failure[]): string {
  const lines = failures.map(({ seed, faults, shrunk }) =>
    [
      `seed ${seed}: ${faults.join('; ')}`,
      `  replay: HOSTILE_ONLY=${seed}`,
      `  smaller page: ${JSON.stringify(shrunk)}`,
    ].join('\n'),
  )
  return `${failures.length} generated pages failed\n${lines.join('\n')}`
}

test(
  `${SEED_LIST.length} seeded pages: nothing released is active, nothing refused is written`,
  LONG_BROWSER_TEST,
  async () => {
    const started = Date.now()
    const counts = {
      released: 0,
      refused: 0,
      evenReleased: 0,
      oddReleased: 0,
      evenSeeds: 0,
      oddSeeds: 0,
    }
    const sample = new LoadSample()
    const sampled: [number, string, Piece][] = []
    const failures: Failure[] = []
    for (const seed of SEED_LIST) {
      const run = await runPage(session, seed, generatePage(seed))
      counts[seed % 2 ? 'oddSeeds' : 'evenSeeds'] += 1
      if (run.faults.length > 0) {
        const stillFails = async (page: Piece) =>
          (await runPage(session, seed, page)).faults.length > 0
        failures.push(await failureOf(seed, run.page, run.faults, stillFails, SHRINK_TRIES))
      }
      if (!isReleased(run)) {
        counts.refused += 1
        continue
      }
      counts.released += 1
      counts[seed % 2 ? 'oddReleased' : 'evenReleased'] += 1
      const html = textOf(run.outcome.bytes)
      if (sample.offer(seed, html)) sampled.push([seed, html, run.page])
    }
    const loadFailures: Failure[] = []
    for (let start = 0; start < sampled.length; start += FILE_LOADS_AT_ONCE) {
      const batch = sampled.slice(start, start + FILE_LOADS_AT_ONCE)
      const results = await Promise.all(
        batch.map(([seed, html]) => loadFaults(`seed ${seed}`, html)),
      )
      for (const [index, fault] of results.entries()) {
        const [seed, , page] = batch[index] as [number, string, Piece]
        if (!fault) continue
        const stillFails = async (candidate: Piece) => {
          const rerun = await runPack(session, itemsOf(candidate), { randomHex: nonceSource(seed) })
          return (
            rerun.bytes !== undefined &&
            (await loadFaults('shrinking', textOf(rerun.bytes))) !== undefined
          )
        }
        loadFailures.push(await failureOf(seed, page, [fault], stillFails, SHRINK_TRIES_FOR_LOADS))
      }
    }
    console.log(
      `seeds ${SEED_LIST.length}: released ${counts.released} (even ${counts.evenReleased} of ${counts.evenSeeds}, odd ${counts.oddReleased} of ${counts.oddSeeds}), refused ${counts.refused}; ${sampled.length} files opened offline; ${Math.round((Date.now() - started) / 1000)} s`,
    )
    const failed = [...failures, ...loadFailures]
    assert.equal(failed.length, 0, describe(failed))
    if (!ONLY && SEED_LIST.length >= 100) {
      // E2 released about 79%; this serializer drops more, so only a run that is mostly one verdict is wrong.
      assert.ok(
        counts.evenReleased > counts.evenSeeds / 4 && counts.oddReleased > counts.oddSeeds / 4,
        'almost nothing was released, so the oracle saw almost nothing',
      )
      assert.ok(counts.refused > 0, 'nothing was refused, so the refusal checks never ran')
    }
  },
)
