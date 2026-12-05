// E2's hand-written hostile cases and E8's attacks, run through `pack` with the Chrome verifier.
// A released case is then opened offline twice, with its policy and without, and must show no
// script, request or connection. A rejected case must be refused by the layer it names, and the
// sink must hold nothing. See `Layer` for why each case names that layer.
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { pathToFileURL } from 'node:url'
import { encodeUtf8, PackmeinError, pack, type VerifyFailure } from '@packmein/core'
import { type ChromeSession, chromeVerify, openChromeSession } from '../src/in-chrome.ts'
import {
  cleanSkeleton,
  DIFFERENCES,
  differenceTrees,
  PLANTED,
  type Raw,
  type RawCase,
  REVIEW_INPUTS,
} from './hostile-bad-files.ts'
import { CASES, type HostileCase } from './hostile-cases.ts'
import {
  BYPASSES,
  FORGERIES,
  imageBelow,
  PAGE_HEADS,
  RESOURCES,
} from './hostile-cases-resources.ts'
import { OTHERS, STYLES } from './hostile-cases-style.ts'
import { type Outcome, readTree, runPack, type Skeleton, skeletonOf } from './hostile-run.ts'
import {
  E4_SKELETONS,
  POISONED,
  type Tamper,
  TOKEN_ATTACKS,
  tampered,
  tokenPage,
} from './hostile-tamper.ts'
import { BROWSER_TEST, isBrowserFinding, scratchPages } from './offline-helpers.ts'

const ALL_CASES: HostileCase[] = [
  ...CASES,
  ...STYLES,
  ...OTHERS,
  ...BYPASSES,
  ...FORGERIES,
  ...RESOURCES,
  ...PAGE_HEADS,
]

/** E2 and E8 count their cases by topic; a topic may hold more, never fewer. */
const MINIMUM_PER_TOPIC: Record<string, number> = {
  'invalid nesting': 11,
  'markup breakouts': 12,
  'text and comment breakouts': 6,
  'page templates': 3,
  'text that changes in a file': 2,
  'foreign look-alikes': 5,
  'attribute names': 4,
  'nested srcdoc frames': 4,
  'declarative shadow roots': 3,
  'form clobbering': 2,
  style: 8,
  'forged tokens': 13,
  'E4 bypass inputs as page content': 2,
}

const FILE_LOADS_AT_ONCE = 4
/** The session stays open for the whole file, so the browser's default limit of a minute is too short. */
const SESSION_LIMIT_MS = 30 * 60_000
const LONG_BROWSER_TEST = { ...BROWSER_TEST, timeout: 600_000 }

const pages = scratchPages()
let session: ChromeSession
let clean: Skeleton
before(async () => {
  session = await openChromeSession({ timeLimitMs: SESSION_LIMIT_MS })
  clean = await cleanSkeleton()
  console.log(`Chrome: ${await session.evaluate('navigator.userAgent')}`)
}, BROWSER_TEST)
after(() => session.close(), BROWSER_TEST)

const textOf = (bytes: Uint8Array | undefined) => new TextDecoder().decode(bytes)

/**
 * A browser strips nothing from a file but its own policy, which E2 removed with the same care:
 * the tag is also written escaped inside each `srcdoc`.
 */
const POLICY_TAG =
  /(?:<|&(?:amp;)*lt;)meta http-equiv=(?:"|&(?:amp;)*quot;)content-security-policy(?:"|&(?:amp;)*quot;) content=(?:"|&(?:amp;)*quot;)[^"&]*(?:"|&(?:amp;)*quot;)(?:>|&(?:amp;)*gt;)/g

function withoutPolicy(html: string, name: string): string {
  const stripped = html.replace(POLICY_TAG, '')
  assert.notEqual(stripped, html, `${name}: no policy tag was found to remove`)
  assert.ok(!stripped.includes('content-security-policy'), `${name}: a policy tag is left`)
  return stripped
}

async function inBatches<T>(items: T[], work: (item: T) => Promise<void>): Promise<void> {
  for (let start = 0; start < items.length; start += FILE_LOADS_AT_ONCE) {
    await Promise.all(items.slice(start, start + FILE_LOADS_AT_ONCE).map(work))
  }
}

function judgeRejection(hostile: HostileCase, outcome: Outcome): void {
  const { name } = hostile
  assert.equal(outcome.error?.code, 'UNSAFE_OUTPUT', `${name}: ${outcome.error?.message}`)
  assert.equal(outcome.written, 0, `${name}: the sink received bytes of a refused page`)
  if (hostile.by === 'token-check') {
    assert.equal(outcome.asked, 0, `${name}: the token check should stop it before the verifier`)
    return
  }
  assert.equal(
    hostile.by,
    'verifier',
    `${name}: a rejected case is stopped by the verifier or the token check`,
  )
  assert.ok(outcome.asked > 0, `${name}: the verifier was never asked`)
  const last = outcome.verdicts.at(-1)
  assert.notEqual(last?.ok, true, `${name}: the verifier approved a refused page`)
}

function judgeRelease(hostile: HostileCase, outcome: Outcome): string {
  const { name } = hostile
  assert.equal(outcome.error, undefined, `${name}: ${outcome.error?.message}`)
  assert.ok(outcome.bytes && outcome.report, `${name}: nothing was released`)
  assert.ok(outcome.asked > 0, `${name}: the verifier was never asked`)
  assert.ok(
    outcome.verdicts.every((verdict) => verdict.ok),
    `${name}: a verdict was not ok`,
  )
  const html = textOf(outcome.bytes)
  for (const pattern of hostile.absent ?? []) {
    assert.doesNotMatch(html, pattern, `${name}: ${pattern} is in the file`)
  }
  for (const part of hostile.present ?? []) {
    assert.ok(html.includes(part), `${name}: ${JSON.stringify(part)} is not in the file`)
  }
  const codes = outcome.report.losses.map((loss) => loss.code)
  for (const code of hostile.losses ?? []) {
    assert.ok(codes.includes(code), `${name}: the loss ${code} is not in ${JSON.stringify(codes)}`)
  }
  if (hostile.by === 'serializer') {
    assert.ok(codes.length > 0, `${name}: labelled as dropped by the serializer, with no loss`)
  } else {
    assert.deepEqual(
      codes.sort(),
      [...(hostile.losses ?? [])].sort(),
      `${name}: labelled as kept as text, but the serializer reported losses`,
    )
  }
  return html
}

async function openLoaded(hostile: HostileCase, path: string): Promise<void> {
  if (!hostile.loaded) return
  const loaded = await openChromeSession({ url: pathToFileURL(path).href })
  try {
    const value = JSON.parse(String(await loaded.evaluate(hostile.loaded.expression)))
    assert.deepEqual(value, hostile.loaded.value, `${hostile.name}: the loaded file differs`)
  } finally {
    await loaded.close()
  }
}

async function referee(hostile: HostileCase, html: string): Promise<void> {
  const { name } = hostile
  const [withPolicy, withoutIt] = await Promise.all([
    pages.check(html),
    pages.check(withoutPolicy(html, name)),
  ])
  assert.deepEqual(withPolicy, [], `${name}: findings with the policy`)
  assert.deepEqual(withoutIt, [], `${name}: findings with the policy removed`)
  await openLoaded(hostile, await pages.write(html))
}

const topics = Map.groupBy(ALL_CASES, (hostile) => hostile.topic)

for (const [topic, cases] of topics) {
  test(`hostile cases: ${topic}`, LONG_BROWSER_TEST, async () => {
    const minimum = MINIMUM_PER_TOPIC[topic] ?? 1
    assert.ok(
      cases.length >= minimum,
      `${topic}: ${cases.length} cases, E2 and E8 count ${minimum}`,
    )
    const released: [HostileCase, string][] = []
    for (const hostile of cases) {
      const outcome = await runPack(session, hostile.items(), hostile.options)
      if (hostile.expect === 'rejected') judgeRejection(hostile, outcome)
      else released.push([hostile, judgeRelease(hostile, outcome)])
    }
    await inBatches(released, ([hostile, html]) => referee(hostile, html))
  })
}

test(
  'no case that is rejected is also written to the sink by a second run',
  BROWSER_TEST,
  async () => {
    const [rejected] = ALL_CASES.filter((hostile) => hostile.expect === 'rejected')
    assert.ok(rejected)
    for (let run = 0; run < 2; run += 1) {
      const outcome = await runPack(session, rejected.items(), rejected.options)
      assert.equal(outcome.written, 0)
    }
  },
)

test('an empty list of items is INVALID_INPUT, not a hostile case', BROWSER_TEST, async () => {
  const sink = { write: async () => undefined }
  await assert.rejects(
    pack([], { verify: chromeVerify(session), sink, route: 'test', version: '0' }),
    (error) => error instanceof PackmeinError && error.code === 'INVALID_INPUT',
  )
})

async function refused(
  raw: Raw,
): Promise<Extract<Awaited<ReturnType<ReturnType<typeof chromeVerify>>>, { ok: false }>> {
  const verdict = await chromeVerify(session)(raw.bytes, raw.tree)
  assert.equal(verdict.ok, false, 'the verifier released bytes it should refuse')
  return verdict as never
}

function assertReason(name: string, reason: VerifyFailure, allowed: VerifyFailure[]): void {
  assert.ok(
    allowed.includes(reason),
    `${name}: refused as ${reason}, expected ${allowed.join(' or ')}`,
  )
}

/** What the bytes do when Chrome opens them with the policy removed: findings mean code or a request. */
async function loadedActive(raw: Raw): Promise<boolean> {
  const html = withoutPolicy(textOf(raw.bytes), 'raw bytes')
  return (await pages.check(html)).length > 0
}

async function runRaw(cases: RawCase[]): Promise<void> {
  for (const hostile of cases) {
    const raw = await hostile.make(clean, session)
    const verdict = await refused(raw)
    assertReason(hostile.name, verdict.reason, hostile.reasons)
    if (hostile.loadsActive) {
      assert.ok(
        await loadedActive(raw),
        `${hostile.name}: the file shows nothing active when loaded`,
      )
    }
  }
}

test('planted bad files are refused, each against its own clean tree', BROWSER_TEST, async () => {
  assert.equal(PLANTED.length, 16)
  await runRaw(PLANTED)
})

test('review inputs of E2 are refused as raw bytes', LONG_BROWSER_TEST, () => runRaw(REVIEW_INPUTS))

for (const difference of DIFFERENCES) {
  test(`parse5 and Chrome differ: ${difference.name}`, LONG_BROWSER_TEST, async () => {
    const trees = await differenceTrees(session, clean, difference.markup)
    const omitted = await refused({ bytes: trees.bytes, tree: trees.omitted })
    assert.ok(['violation', 'mismatch'].includes(omitted.reason), omitted.detail)
    const listed = await chromeVerify(session)(trees.bytes, trees.listed)
    if (difference.whenListed === 'ok') {
      assert.deepEqual(listed, { ok: true })
      const html = textOf(trees.bytes)
      assert.deepEqual(await pages.check(html), [], `${difference.name}: findings with the policy`)
    } else {
      assert.ok(!listed.ok && listed.reason === difference.whenListed, JSON.stringify(listed))
    }
  })
}

async function runTampers(attacks: Tamper[], skeleton: Skeleton): Promise<void> {
  for (const attack of attacks) {
    const raw = tampered(skeleton, attack)
    assertReason(attack.name, (await refused(raw)).reason, attack.reasons)
    const html = textOf(raw.bytes)
    const listed = await chromeVerify(session)(raw.bytes, await readTree(session, html))
    assert.equal(
      listed.ok,
      !attack.scanAlone,
      `${attack.name}: with the tampered text listed as intended, the scan ${attack.scanAlone ? 'must' : 'cannot'} refuse it`,
    )
  }
}

test('E8 token attacks are refused by the tree match or the scan', BROWSER_TEST, async () => {
  assert.equal(TOKEN_ATTACKS.length, 28)
  await runTampers(TOKEN_ATTACKS, await skeletonOf(tokenPage()))
})

test(
  'E4 skeletons with a real handler after a 300-letter run are refused',
  BROWSER_TEST,
  async () => {
    await runTampers(E4_SKELETONS, await skeletonOf(tokenPage()))
  },
)

for (const poisoned of POISONED) {
  test(`a serializer with a hole: ${poisoned.name}`, LONG_BROWSER_TEST, async () => {
    const html = clean.html.replace('</body>', `${poisoned.fragment}</body>`)
    const asWritten = await readTree(session, html)
    const verdict = await chromeVerify(session)(encodeUtf8(html), asWritten)
    assert.ok(!verdict.ok && verdict.reason === 'violation', JSON.stringify(verdict))
    // The tree match cannot help here, since the intended tree lists the address. With a lax scan
    // this file would be released, and some of these run code, which is what the scan prevents.
    const findings = await pages.check(withoutPolicy(html, poisoned.name))
    assert.ok(findings.length > 0, `${poisoned.name}: the offline check finds nothing`)
    assert.equal(
      findings.some(isBrowserFinding),
      poisoned.runs,
      `${poisoned.name}: what Chrome did`,
    )
  })
}

test('an image past the frame depth limit is never written', BROWSER_TEST, async () => {
  const outcome = await runPack(session, imageBelow(10))
  assert.equal(outcome.error, undefined)
  const html = textOf(outcome.bytes)
  assert.deepEqual(
    outcome.report?.losses.map((loss) => loss.code),
    ['frame-unreadable'],
  )
  assert.doesNotMatch(html, /data:image\/png;base64,[A-Za-z0-9]/)
  // The offline scan allows 8 levels and the unreadable frame stands at the ninth, so it says so.
  const findings = await pages.check(html)
  assert.deepEqual(
    findings.map((finding) => finding.detail),
    ['nested too deeply'],
  )
})
