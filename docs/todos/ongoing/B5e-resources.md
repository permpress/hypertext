# B5e: Score the visual resources a saved file keeps

| Field | Value |
|---|---|
| ID | `B5e` |
| Status | `ongoing` |
| Plan | [packmein v1](../../plans/packmein-v1.md), sections 7.1, 7.2 and 9.2 |
| Depends on | B5d |
| ADRs | [0002](../../decisions/0002-mit-clean-implementation.md), [0004](../../decisions/0004-split-packages-under-packmein-scope.md) |
| Branch | `test/b5e-resources` |
| PR title | `test(harness): score the resources a saved file keeps` |
| Size | M (planned) |
| PR | — |

## Goal

Find the images and fonts a live page shows and fail a saved file that misses one, weighted by area.

## Context

- [Plan](../../plans/packmein-v1.md), section 7.2: missing visual resources, weighted by area.

## Scope

**In scope:** resource reading and scoring, saved files for the `image`, `font` and `stylesheet` fixtures, and deletions.

**Out of scope:** size against resource bytes ([B7](B7-state-and-cost-measures.md)).

## Target files

| File | Change |
|---|---|
| `packages/harness/src/reference.ts`, `compare.ts`, `thresholds.ts` | resources |
| `packages/harness/fixtures/<name>/saved.html` | (new) |

## Steps

- [ ] Read the resources through the debugging interface.
- [ ] Score missing resources by area.
- [ ] Delete each image, font and stylesheet in turn and expect a failure.

## Edge cases (must be covered)

| Input | Expected |
|---|---|
| Images of different size | Fails, not a crash |
| A font that fails to load | Fails |
| A resource used only inside a shadow tree or frame | Measured |

## Acceptance criteria

Correct files pass and each deletion fails.

## Tests

`node:test` with fixtures, offline; at least one case for each edge case.

## Verification

```sh
make ci
```

## Docs to update

`docs/agents/commands.md`, `docs/agents/layout.md` and `AGENTS.md` where commands or folders change.

## Risks and open questions

How to weigh a font by area is unsettled. Thresholds are proposals; record the measured noise.

## Definition of done

- [ ] Claimed: first commit moved this file `ready/` -> `ongoing/`
- [ ] Follows the applicable guidelines
- [ ] Both `/code-review` rounds run per `AGENTS.md`; findings and fixes in commit messages
- [ ] `/write-readable-code` run if code changed; findings fixed or explained, listed in commit messages
- [ ] Prose drafted with `/writing` and reviewed with `/writing-review`
- [ ] `make check` and `make test` green
- [ ] Moved `ongoing/` -> `done/` in the last work commit; plan updated; Implementation Record added
