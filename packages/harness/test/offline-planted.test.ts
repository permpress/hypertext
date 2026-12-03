// Opens planted faults of which the browser run itself shows something, and expects just that. That
// the static scan finds every planted fault in every position is tested with the scan.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { BrowserSignal } from '../src/open-offline.ts'
import { loadPlantedFaults, POSITIONS, type Position } from '../src/planted.ts'
import { BROWSER_TEST, isBrowserFinding, SECRETS, scratchPages } from './offline-helpers.ts'

const { check } = scratchPages()

type Shown = Partial<Record<Position, BrowserSignal[]>>
const everywhere = (...signals: BrowserSignal[]): Shown => ({
  'at the top': signals,
  'in a frame': signals,
  'in a shadow template': signals,
})
// A sandboxed frame runs no script.
const outsideFrames = (...signals: BrowserSignal[]): Shown => ({
  'at the top': signals,
  'in a shadow template': signals,
})
const FETCHED = everywhere('browser request', 'sinkhole')
const RUN_AND_REQUESTED: Shown = {
  ...outsideFrames('browser request', 'browser script'),
  'in a frame': ['browser request'],
}
const SHOWN_SECRET = everywhere('browser page')

/**
 * The signals that Chrome 158 showed for a fault, by position. A position left out is not opened;
 * a fault left out showed nothing that is asserted here.
 */
const BROWSER_SHOWS: Record<string, Shown> = {
  'blocked remote image': FETCHED,
  preconnect: everywhere('sinkhole'),
  'refresh tag': { 'at the top': ['browser request', 'sinkhole'], 'in a frame': [] },
  'sibling file': everywhere('browser request'),
  'script element': outsideFrames('browser script'),
  'event handler': outsideFrames('browser script'),
  'css escaped import': FETCHED,
  'css escaped url': FETCHED,
  'remote reference in data stylesheet': FETCHED,
  'handler under select': RUN_AND_REQUESTED,
  'split svg style under select': FETCHED,
  'svg mask and cursor under select': FETCHED,
  'tag hidden after textarea': RUN_AND_REQUESTED,
  // With scripts off, as in a sandboxed frame, Chrome reads what noscript holds as markup.
  'handler in noscript': { 'at the top': [], 'in a frame': ['browser request'] },
  'closed shadow root': outsideFrames('browser script'),
  'secret in text': SHOWN_SECRET,
  'secret split by tags': SHOWN_SECRET,
  'secret in an attribute': SHOWN_SECRET,
  'secret percent-encoded in an address': SHOWN_SECRET,
  'secret percent-encoded six times': SHOWN_SECRET,
}

const faults = await loadPlantedFaults()

test('every fault expected in the browser is a planted one', () => {
  const planted = faults.map(({ name }) => name)
  assert.deepEqual(
    Object.keys(BROWSER_SHOWS).filter((name) => !planted.includes(name)),
    [],
  )
})

async function assertShows(html: string, position: Position, expected: BrowserSignal[]) {
  const found = await check(POSITIONS[position](html), { secrets: SECRETS })
  const signals = new Set(found.filter(isBrowserFinding).map(({ where }) => where))
  assert.deepEqual(
    [...signals].sort(),
    [...expected].sort(),
    `${position}: ${JSON.stringify(found)}`,
  )
}

for (const { name, html } of faults) {
  const shown = BROWSER_SHOWS[name]
  if (!shown) continue
  test(`the browser run shows a planted fault: ${name}`, BROWSER_TEST, async () => {
    const outcomes = await Promise.allSettled(
      Object.entries(shown).map(([position, expected]) =>
        assertShows(html, position as Position, expected),
      ),
    )
    // Every browser has ended before a failure is thrown.
    const failures = outcomes.flatMap((end) => (end.status === 'rejected' ? [end.reason] : []))
    if (failures.length > 0) throw new AggregateError(failures, failures.join('\n'))
  })
}
