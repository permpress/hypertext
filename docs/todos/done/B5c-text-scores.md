# B5c: Score the text a saved file keeps

| Field | Value |
|---|---|
| ID | `B5c` |
| Status | `done` |
| Plan | [packmein v1](../../plans/packmein-v1.md), sections 7.1, 7.2 and 9.2 |
| Depends on | B5b |
| ADRs | [0002](../../decisions/0002-mit-clean-implementation.md), [0004](../../decisions/0004-split-packages-under-packmein-scope.md) |
| Branch | `test/b5c-text-scores` |
| PR title | `test(harness): score the text a saved file keeps` |
| Size | M (planned) |
| PR | — |

## Goal

Compare the visible text of a live fixture page with a hand-written saved file and fail on lost, extra or reordered text.

## Context

- [Plan](../../plans/packmein-v1.md), section 7.2: measures and starting thresholds.

## Scope

**In scope:** three scores, thresholds in one file, saved files for the fixtures whose text needs no embedded resource, and deleted paragraphs.

**Out of scope:** frames ([B5d](B5d-frame-text.md)) and resources ([B5e](B5e-resources.md)).

## Target files

| File | Change |
|---|---|
| `packages/harness/src/compare.ts` | (new) `compare(reference, saved): Scores` |
| `packages/harness/src/thresholds.ts` | (new) |
| `packages/harness/fixtures/<name>/saved.html` | (new) hand-written correct files that pass `checkOffline` |
| `packages/harness/test/compare.test.ts` | (new) |

## Steps

- [ ] Score visible text kept, extra text and order.
- [ ] Delete each paragraph of each correct file in turn and expect a failure.

## Edge cases (must be covered)

| Input | Expected |
|---|---|
| Text that is present but hidden in the saved file | Counts as lost |
| Extra visible text | Fails |
| The same words in another order | Fails the order measure |

## Acceptance criteria

Correct files pass every score and each deletion fails one.

## Tests

`node:test` with fixtures, offline; at least one case for each edge case.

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

## Implementation Record

Done 2026-12-03.

- **Built:** `src/compare.ts` (`compare(reference, saved): Scores`), `src/thresholds.ts` (fixture and real-page thresholds from plan 7.2, and `failedScores`), `fixtures/text/saved.html` and `fixtures/shadow/saved.html`, and `test/compare.test.ts`.
- **Measures:** word by word. `kept` is shared words over reference words; `noExtra` is shared words over saved words, so 1 means nothing was added; `order` is the longest run of words in common order over shared words. A word counts as often as both sides hold it.
- **Edge values:** two empty texts score 1 everywhere; a saved text with none of the reference's words scores 0 on `order`.
- **Measured noise:** five fixtures (`text`, `shadow`, `stylesheet`, `image`, `font`) read live three times each: every pair scored 1.000 on all three measures. The real-page thresholds stay unmeasured proposals, as no real page has been read.
- **Acceptance:** the two saved files pass `checkOffline` with no findings and every fixture score; deleting each of their paragraphs in turn fails one. A paragraph hidden in the saved file counts as lost, an added one fails `noExtra`, and a moved one fails `order`.
- **Not covered:** `stylesheet`, `image` and `font` have no saved file, as their saved files need embedded resources ([B5e](B5e-resources.md)); `frames` waits for [B5d](B5d-frame-text.md).
- **Review changes:** `extra` became `noExtra`, so that 1 is the good end; the order measure is a longest common subsequence after the shared start and end are cut off, to keep the table small on near copies; a test compares the manifest text with a live read. `order` ignores lost words, so it is read with `kept`.
- **Limit:** the deletion tests start Chrome once for each text block, about 25 seconds for four blocks; a fixture with many blocks needs a test for each block or one shared session.
