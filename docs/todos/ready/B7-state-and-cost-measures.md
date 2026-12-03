# B7: Measure state, size, time and memory

| Field | Value |
|---|---|
| ID | `B7` |
| Status | `ready` |
| Plan | [packmein v1](../../plans/packmein-v1.md), sections 7 and 9.2 |
| Depends on | B5f |
| ADRs | None |
| Branch | `test/b7-state-cost-measures` |
| PR title | `test(harness): measure state, size, time and memory` |
| Size | M |
| PR | — |

## Goal

Add the plan section 7.2 rows that [B5a](../ongoing/B5a-visible-text.md) to [B5f](B5f-pixels.md) leave out.

## Context

- [Plan](../../plans/packmein-v1.md), section 7.2: the measures and starting thresholds.

## Scope

**In scope:** form, dialog, shadow and canvas state; output size; time and peak memory.

**Out of scope:** real-page runs.

## Target files

| File | Change |
|---|---|
| `packages/harness/src/compare.ts` | add state scores |
| `packages/harness/src/cost.ts` | (new) size against unique resource bytes, time, peak memory |
| `packages/harness/test/cost.test.ts` | (new) |

## Steps

- [ ] Read reference state through the debugging interface.
- [ ] Compare output size with the sum of unique resource bytes.
- [ ] Record time and peak memory for each fixture.

## Edge cases (must be covered)

| Input | Expected |
|---|---|
| A saved file with a changed checkbox, closed dialog or blank canvas | Fails |
| A resource embedded twice, past the size limit | Fails the size measure |
| A run where memory cannot be read | Reported as missing, not as zero |

## Acceptance criteria

Correct files pass and each planted change fails.

## Tests

`node:test` with fixtures, offline; one case per edge case.

## Verification

```sh
make ci
```

## Docs to update

`docs/agents/commands.md` where commands change, and the plan.

## Risks and open questions

Browser test builds are not release browsers; record which ran.

## Definition of done

- [ ] Claimed: first commit moved this file `ready/` -> `ongoing/`
- [ ] Follows the applicable guidelines
- [ ] Both `/code-review` rounds run per `AGENTS.md`; findings and fixes in commit messages
- [ ] `/write-readable-code` run if code changed; findings fixed or explained, listed in commit messages
- [ ] Prose drafted with `/writing` and reviewed with `/writing-review`
- [ ] `make check` and `make test` green
- [ ] Moved `ongoing/` -> `done/` in the last work commit; plan updated; Implementation Record added
