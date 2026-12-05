import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  DEFAULT_REPAIR_STEPS,
  PackmeinError,
  repairLosses,
  type Settled,
  settleNesting,
  type TreeDocument,
  type TreeElement,
  type TreeNode,
  type Verifier,
  type VerifyResult,
  writeTree,
} from '../src/index.ts'
import { BODY, bodyOf, el, page, ruleVerifier, shape } from './repair-helpers.ts'

const noCheck = { checkSkeleton: () => {} }

function firstOf(doc: TreeDocument) {
  return { html: writeTree(doc), tree: doc }
}

function released(settled: Settled) {
  assert.equal(settled.ok, true, 'refused')
  return settled.ok ? settled : assert.fail('unreachable')
}

function refused(settled: Settled) {
  assert.equal(settled.ok, false, 'released')
  return settled.ok ? assert.fail('unreachable') : settled
}

const MISMATCH = (path: string): VerifyResult => ({
  ok: false,
  reason: 'mismatch',
  path,
  detail: 'the parser read no node here',
})

test('a tree that matches is released with no repair and one verification', async () => {
  const verify = ruleVerifier()
  const settled = released(await settleNesting(firstOf(page(el('p', ['x']))), verify, noCheck))
  assert.deepEqual(settled.steps, [])
  assert.equal(verify.calls.length, 1)
})

test('each repair is written again and verified again, and the loop ends on a match', async () => {
  const verify = ruleVerifier()
  const doc = page(el('p', ['a', el('div'), 'b', el('div'), 'c']), el('table', [el('tr')]))
  const settled = released(await settleNesting(firstOf(doc), verify, noCheck))
  assert.equal(shape(bodyOf(settled.tree)), 'p("a") div() p("b") div() p("c") table(tbody(tr()))')
  assert.equal(settled.html, writeTree(settled.tree))
  assert.deepEqual(
    settled.steps.map(({ kind, names }) => `${kind} ${names.join('>')}`),
    ['split p', 'split p', 'wrap tr>tbody'],
  )
  assert.equal(verify.calls.length, 4)
  assert.equal(verify.calls.at(-1), settled.html)
})

test('every skeleton is checked before it is verified, the first and the last included', async () => {
  const verify = ruleVerifier()
  const events: string[] = []
  const wrapped: Verifier = async (bytes, tree) => {
    events.push('verify')
    return verify(bytes, tree)
  }
  await settleNesting(firstOf(page(el('p', [el('div')]))), wrapped, {
    checkSkeleton: () => events.push('check'),
  })
  assert.deepEqual(events, ['check', 'verify', 'check', 'verify'])
})

test('a skeleton that the check refuses is never verified, and the error comes through', async () => {
  const verify = ruleVerifier()
  let checked = 0
  const refusal = new PackmeinError('UNSAFE_OUTPUT', 'token')
  await assert.rejects(
    settleNesting(firstOf(page(el('p', [el('div')]))), verify, {
      checkSkeleton: () => {
        checked += 1
        if (checked === 2) throw refusal
      },
    }),
    (error) => error === refusal,
  )
  assert.equal(verify.calls.length, 1)
})

for (const reason of ['violation', 'closed-shadow-root', 'encoding', 'depth'] as const) {
  test(`a ${reason} failure ends the loop with no repair`, async () => {
    let calls = 0
    const verify: Verifier = async () => {
      calls += 1
      return { ok: false, reason, path: `${BODY}/p[0]/div[0]`, detail: 'd' }
    }
    const result = refused(
      await settleNesting(firstOf(page(el('p', [el('div')]))), verify, noCheck),
    )
    assert.equal(result.failure.reason, reason)
    assert.deepEqual(result.steps, [])
    assert.equal(calls, 1)
  })
}

test("a mismatch outside the three classes is refused with the verifier's own reason and path", async () => {
  const verify: Verifier = async () => MISMATCH(`${BODY}/div[0]/span[0]`)
  const result = refused(
    await settleNesting(firstOf(page(el('div', [el('span')]))), verify, noCheck),
  )
  assert.deepEqual(result.failure, MISMATCH(`${BODY}/div[0]/span[0]`))
})

test('a repair that leaves the same path is undone and the next recipe runs on the earlier tree', async () => {
  const path = `${BODY}/a[0]/a[1]`
  const seen: string[] = []
  const verify: Verifier = async (bytes) => {
    const html = new TextDecoder().decode(bytes)
    seen.push(html)
    // The first two shapes stay wrong at the same path, the third (a span) is read as written.
    return html.includes('<span>') ? { ok: true } : MISMATCH(path)
  }
  const doc = page(el('a', ['x', el('a', ['y']), 'z']))
  const settled = released(await settleNesting(firstOf(doc), verify, noCheck))
  assert.deepEqual(
    settled.steps.map(({ kind }) => kind),
    ['retag'],
  )
  assert.equal(shape(bodyOf(settled.tree)), 'a("x" span("y") "z")')
  assert.equal(seen.length, 3)
})

test('a repair that leaves the same path with no recipe left is refused with that mismatch', async () => {
  const path = `${BODY}/a[0]/a[1]`
  const verify: Verifier = async () => MISMATCH(path)
  const result = refused(
    await settleNesting(firstOf(page(el('a', ['x', el('a'), 'z']))), verify, noCheck),
  )
  assert.equal(result.failure.path, path)
  assert.deepEqual(result.steps, [])
})

test('the cap counts every repair, and a refusal at the cap carries the last mismatch', async () => {
  const defects = Array.from({ length: 10 }, () => el('p', [el('div')]))
  for (const maxSteps of [0, 1, 5, 9]) {
    const verify = ruleVerifier()
    const result = refused(
      await settleNesting(firstOf(page(...defects)), verify, { ...noCheck, maxSteps }),
    )
    assert.equal(result.steps.length, maxSteps)
    assert.equal(result.failure.reason, 'mismatch')
    assert.equal(verify.calls.length, maxSteps + 1)
  }
  const exact = ruleVerifier()
  assert.equal(
    (await settleNesting(firstOf(page(...defects)), exact, { ...noCheck, maxSteps: 10 })).ok,
    true,
  )
})

test('the default cap is 60: 60 defects settle and 61 are refused', async () => {
  const defects = (count: number) => Array.from({ length: count }, () => el('p', [el('div')]))
  assert.equal(DEFAULT_REPAIR_STEPS, 60)
  const settled = released(
    await settleNesting(firstOf(page(...defects(60))), ruleVerifier(), noCheck),
  )
  assert.equal(settled.steps.length, 60)
  const result = refused(
    await settleNesting(firstOf(page(...defects(61))), ruleVerifier(), noCheck),
  )
  assert.equal(result.steps.length, 60)
})

/** `p(span(p(span(…))))`, a chain where lifting one `p` out of its `span` exposes the next. */
function chainOfPs(levels: number): TreeDocument {
  let inner = el('p', ['end'])
  for (let level = 1; level < levels; level += 1) inner = el('p', [el('span', [inner])])
  return page(inner)
}

const P_IN_P_OR_SPAN: Parameters<typeof ruleVerifier>[0] = (node, parent) =>
  node.name === 'p' && (parent.name === 'span' || parent.name === 'p')

test('a tree where each repair exposes another defect settles within the cap or is refused at it', async () => {
  const fits = released(
    await settleNesting(firstOf(chainOfPs(25)), ruleVerifier(P_IN_P_OR_SPAN), noCheck),
  )
  assert.equal(fits.steps.length, 48)
  const verify = ruleVerifier(P_IN_P_OR_SPAN)
  const result = refused(await settleNesting(firstOf(chainOfPs(40)), verify, noCheck))
  assert.equal(result.steps.length, DEFAULT_REPAIR_STEPS)
  assert.equal(result.failure.reason, 'mismatch')
  assert.equal(verify.calls.length, DEFAULT_REPAIR_STEPS + 1)
})

for (const maxSteps of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, '5' as unknown as number]) {
  test(`maxSteps ${String(maxSteps)} is invalid input`, async () => {
    await assert.rejects(
      settleNesting(firstOf(page()), ruleVerifier(), { ...noCheck, maxSteps }),
      (error) => error instanceof PackmeinError && error.code === 'INVALID_INPUT',
    )
  })
}

function isRefusal(code: string) {
  return (error: unknown) => error instanceof PackmeinError && error.code === code
}

const BAD_VERDICTS: [string, () => unknown][] = [
  ['undefined', () => undefined],
  ['null', () => null],
  ['a verifier that rejects', () => Promise.reject(new Error('crash'))],
  [
    'a verdict whose ok throws',
    () =>
      new Proxy(
        {},
        {
          get: () => {
            throw new Error('trap')
          },
        },
      ),
  ],
  [
    'a verdict whose path throws',
    () => ({
      ok: false,
      reason: 'mismatch',
      get path(): string {
        throw new Error('getter')
      },
      detail: '',
    }),
  ],
]

for (const [name, verdict] of BAD_VERDICTS) {
  test(`${name} is an unsafe output, never a pass`, async () => {
    const verify = (async () => verdict()) as unknown as Verifier
    await assert.rejects(
      settleNesting(firstOf(page(el('p', [el('div')]))), verify, noCheck),
      isRefusal('UNSAFE_OUTPUT'),
    )
  })
}

test('a verdict of ok:"yes" is not a pass', async () => {
  const verify = (async () => ({
    ok: 'yes',
    reason: 'mismatch',
    path: '',
    detail: '',
  })) as unknown as Verifier
  const result = refused(await settleNesting(firstOf(page()), verify, noCheck))
  assert.equal(result.steps.length, 0)
})

test('a path that is not a string is refused, not repaired', async () => {
  const verify = (async () => ({
    ok: false,
    reason: 'mismatch',
    path: 7,
    detail: '',
  })) as unknown as Verifier
  const result = refused(await settleNesting(firstOf(page(el('p', [el('div')]))), verify, noCheck))
  assert.deepEqual(result.steps, [])
})

test('an abort from the verifier passes through as it is', async () => {
  const aborted = new PackmeinError('ABORTED', 'stop')
  const verify: Verifier = async () => {
    throw aborted
  }
  await assert.rejects(
    settleNesting(firstOf(page()), verify, noCheck),
    (error) => error === aborted,
  )
})

test('a frame repair reports one loss for the frame, and a top-level repair one for the top document', async () => {
  const inner = page(el('p', [el('div')]))
  const frame = el(
    'iframe',
    [],
    [
      ['sandbox', ''],
      ['srcdoc', writeTree(inner)],
    ],
  )
  frame.srcdoc = inner
  const doc = page(el('p', [el('div')]), frame, el('table', [el('tr'), el('tr')]))
  const settled = released(await settleNesting(firstOf(doc), ruleVerifier(), noCheck))
  assert.deepEqual(repairLosses(settled.steps), [
    { code: 'nesting-repaired', detail: 'top document: split p (1), wrapped tr in tbody (2)' },
    { code: 'nesting-repaired', detail: `frame ${BODY}/iframe[1]: split p (1)` },
  ])
})

test('no repair, no loss', () => {
  assert.deepEqual(repairLosses([]), [])
})

function holdsLink(node: TreeNode): boolean {
  return (
    typeof node === 'object' &&
    'name' in node &&
    (node.name === 'a' || node.children.some(holdsLink))
  )
}

test('a split that lifts the defect one level is progress even when the parser names the same path', async () => {
  // A parser that names the first child of the outer link for as long as a link is nested in it.
  const verify: Verifier = async (_, tree) => {
    const outer = bodyOf(tree)[0] as TreeElement
    const first = outer.children[0] as TreeElement
    return outer.children.some(holdsLink) ? MISMATCH(`${BODY}/a[0]/${first.name}[0]`) : { ok: true }
  }
  const inner = el('a', ['y'], [['href', '#b']])
  const doc = page(el('a', [el('div', [el('div', [inner])])], [['href', '#a']]))
  const settled = released(await settleNesting(firstOf(doc), verify, noCheck))
  assert.deepEqual(
    settled.steps.map(({ kind }) => kind),
    ['split', 'split', 'split'],
  )
  assert.equal(writeTree(settled.tree).includes('href="#b"'), true)
})

test('a repair that makes the skeleton longer than the limit is refused, not written', async () => {
  const long = 'x'.repeat(2 ** 26 + 1)
  const doc = page(el('a', ['x', el('a', ['y']), 'z'], [['title', long]]))
  await assert.rejects(
    settleNesting(firstOf(doc), ruleVerifier(), noCheck),
    isRefusal('INVALID_INPUT'),
  )
})
