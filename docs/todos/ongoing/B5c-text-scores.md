# B5c: Score the text a saved file keeps

| Field | Value |
|---|---|
| ID | `B5c` |
| Status | `ongoing` |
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
