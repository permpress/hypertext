# B5g: Score the pixels of a saved file

| Field | Value |
|---|---|
| ID | `B5g` |
| Status | `ongoing` |
| Plan | [packmein v1](../../plans/packmein-v1.md), sections 7.1, 7.2 and 9.2 |
| Depends on | B5f |
| ADRs | [0002](../../decisions/0002-mit-clean-implementation.md), [0004](../../decisions/0004-split-packages-under-packmein-scope.md) |
| Branch | `test/b5g-pixels` |
| PR title | `test(harness): compare the pixels of saved files` |
| Size | M (planned) |
| PR | — |

## Goal

Fail a saved file whose screenshot differs from the live page.

## Context

- [Plan](../../plans/packmein-v1.md), section 7.2: differing pixels.

## Scope

**In scope:** screenshots of both, a pixel score, and a last run of every deletion.

**Out of scope:** state, size, time and memory measures ([B7](B7-state-and-cost-measures.md)) and real-page runs.

## Target files

| File | Change |
|---|---|
| `packages/harness/src/reference.ts`, `compare.ts`, `thresholds.ts` | pixels |
| `packages/harness/test/compare.test.ts` | pixel cases |

## Steps

- [ ] Take both screenshots at one viewport and scale.
- [ ] Score differing pixels.
- [ ] Run each deletion against every measure.

## Edge cases (must be covered)

| Input | Expected |
|---|---|
| Images of different size | Fails, not a crash |
| A recoloured block | Fails |

## Acceptance criteria

Correct files pass every measure and each deletion fails one.

## Tests

`node:test` with fixtures, offline; at least one case for each edge case.

## Verification

```sh
make ci
```

## Docs to update

`docs/agents/commands.md`, `docs/agents/layout.md` and `AGENTS.md` where commands or folders change.

## Risks and open questions

Decoding screenshots without a new dependency is untried. Thresholds are proposals; record the measured noise.

## Definition of done

- [ ] Claimed: first commit moved this file `ready/` -> `ongoing/`
- [ ] Follows the applicable guidelines
- [ ] Both `/code-review` rounds run per `AGENTS.md`; findings and fixes in commit messages
- [ ] `/write-readable-code` run if code changed; findings fixed or explained, listed in commit messages
- [ ] Prose drafted with `/writing` and reviewed with `/writing-review`
- [ ] `make check` and `make test` green
- [ ] Moved `ongoing/` -> `done/` in the last work commit; plan updated; Implementation Record added
