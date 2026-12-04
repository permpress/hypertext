# B5f: Score where a saved file puts its boxes

| Field | Value |
|---|---|
| ID | `B5f` |
| Status | `ongoing` |
| Plan | [packmein v1](../../plans/packmein-v1.md), sections 7.1, 7.2 and 9.2 |
| Depends on | B5e |
| ADRs | [0002](../../decisions/0002-mit-clean-implementation.md), [0004](../../decisions/0004-split-packages-under-packmein-scope.md) |
| Branch | `test/b5f-layout-boxes` |
| PR title | `test(harness): compare the boxes of saved files` |
| Size | M (planned) |
| PR | — |

## Goal

Fail a saved file whose visible boxes move or change size.

## Context

- [Plan](../../plans/packmein-v1.md), section 7.2: fixtures need all visible boxes within 1 px; real pages need 97% by area within 2 px.

## Scope

**In scope:** box reading and scoring at one viewport.

**Out of scope:** pixels ([B5g](B5g-pixels.md)).

## Target files

| File | Change |
|---|---|
| `packages/harness/src/reference.ts`, `compare.ts`, `thresholds.ts` | boxes |
| `packages/harness/test/compare.test.ts` | box cases |

## Steps

- [ ] Read the boxes with animations stopped, as the text is read.
- [ ] Score the share of box area within the limit.

## Edge cases (must be covered)

| Input | Expected |
|---|---|
| A box moved past the limit | Fails |
| An animated page read twice | The same boxes |
| A box only inside a shadow tree or frame | Measured |

## Acceptance criteria

Correct files pass and each planted shift fails.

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
