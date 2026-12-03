# B5: Measure whether a saved file keeps the text, resources, layout and pixels

| Field | Value |
|---|---|
| ID | `B5` |
| Status | `ready` |
| Plan | [packmein v1](../../plans/packmein-v1.md), sections 7.1, 7.2 and 9.2 |
| Depends on | B4 |
| ADRs | [0002](../../decisions/0002-mit-clean-implementation.md), [0004](../../decisions/0004-split-packages-under-packmein-scope.md) |
| Branch | `test/b5-fidelity-checks` |
| PR title | `test(harness): compare saved files with the live page` |
| Size | L (split into B5a, text and resources, and B5b, layout and pixels, before starting) |
| PR | — |

## Goal

Compare a live fixture page with a saved file and score text, resources, boxes and pixels.

## Context

- [Plan](../../plans/packmein-v1.md), section 7.2: measures and starting thresholds.
- Section 7.1: read reference text and state through the debugging interface, not through packmein code.

## Scope

**In scope:** scores, thresholds in one file, and deletion tests.

**Out of scope:** real-page runs; state, size, time and memory measures ([B7](B7-state-and-cost-measures.md)).

## Target files

| File | Change |
|---|---|
| `packages/harness/src/reference.ts` | (new) text, resources and boxes read over the DevTools Protocol |
| `packages/harness/src/compare.ts` | (new) `compare(reference, saved): Scores` |
| `packages/harness/fixtures/<name>/saved.html` | (new) hand-written correct file that passes B4 |
| `packages/harness/src/thresholds.ts` | (new) |
| `packages/harness/test/compare.test.ts` | (new) |

## Steps

- [ ] When splitting, make B5a depend on B4's last part and B5b on B5a, and update every `Depends on` that names B5.
- [ ] Capture the reference at one moment, with animations stopped.
- [ ] Score visible text kept, extra text and order; missing resources by area; boxes within 2 px; differing pixels.
- [ ] For each correct file, delete one paragraph, image, font and frame in turn and expect a failure.

## Edge cases (must be covered)

| Input | Expected |
|---|---|
| Text that is present but hidden in the saved file | Counts as lost |
| Extra visible text | Fails |
| The same words in another order | Fails the order measure |
| Images of different size | Fails, not a crash |
| Content only inside a shadow tree or frame | Measured |

## Acceptance criteria

Correct files pass every measure and each deletion fails one.

## Tests

`node:test` with fixtures, offline.

## Verification

```sh
make ci
```

## Docs to update

`docs/agents/commands.md`, `docs/agents/layout.md` and `AGENTS.md` where commands or folders change.

## Risks and open questions

Thresholds are proposals; record the measured noise.

## Definition of done

- [ ] Claimed: first commit moved this file `ready/` -> `ongoing/`
- [ ] Follows the applicable guidelines
- [ ] Both `/code-review` rounds run per `AGENTS.md`; findings and fixes in commit messages
- [ ] `/write-readable-code` run if code changed; findings fixed or explained, listed in commit messages
- [ ] Prose drafted with `/writing` and reviewed with `/writing-review`
- [ ] `make check` and `make test` green
- [ ] Moved `ongoing/` -> `done/` in the last work commit; plan updated; Implementation Record added
