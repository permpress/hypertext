# E4: Measure memory for records and parse5 on large pages

| Field | Value |
|---|---|
| ID | `E4` |
| Status | `done` |
| Plan | [packmein v1](../../plans/packmein-v1.md), section 9.1 |
| Depends on | None |
| ADRs | [0002](../../decisions/0002-mit-clean-implementation.md), [0003](../../decisions/0003-read-copyleft-source-for-ideas.md) |
| Branch | `docs/e4-large-page-memory` |
| PR title | `docs(research): record E4 large page memory results` |
| Size | M |
| PR | [#7](https://github.com/permpress/packmein/pull/7) |

## Goal

Answer one question: Can records and parse5 handle large pages within limits?

## Context

- [Capture engine research](../../research/capture-engine/README.md): the design the experiment tests.

## Scope

**In scope:** throwaway code on a `spike/` branch, and a results page under `docs/research/capture-engine/`.

**Out of scope:** engine code, which starts after the experiments.

## Target files

| File | Change |
|---|---|
| `spikes/large-page-memory/` on `spike/e4-large-page-memory` | (new, never merged) experiment code |
| `docs/research/capture-engine/large-page-memory.md` | (new) results |

## Steps

- [x] Build local test pages and the smallest code that answers the question.
- [x] Run it, and record versions, commands, results and what was not tested.
- [x] Link the results from the research README and update the plan.

## Edge cases (must be covered)

| Input | Expected |
|---|---|
| One very large asset | Peak memory recorded |
| Many small nodes | Peak memory recorded |

## Acceptance criteria

- Pass condition: Peak memory recorded for stated page, resource and asset sizes.
- If it fails: Change the record format before the core fixes it.
- The result states pass, fail or partly, with the evidence.

## Tests

None committed to `main`; the experiment is its own check.

## Verification

```sh
make check
make test
```

## Docs to update

The results page, the research README and the plan.

## Risks and open questions

Results from local test pages may not hold for real pages.

## Definition of done

- [x] Claimed: first commit moved this file `ready/` -> `ongoing/`
- [x] Follows the applicable guidelines
- [ ] `/code-review` run per `AGENTS.md`; findings and fixes in commit messages
- [x] `/writing-review` run on any prose
- [x] `make check` and `make test` green
- [x] Moved `ongoing/` -> `done/` in the last work commit; plan updated; Implementation Record added

## Implementation Record (2026-12-03)

- **Built:** throwaway code on branch `spike/e4-large-page-memory`; [results](../../research/capture-engine/large-page-memory.md).
- **Verdict:** partly. Peak memory was recorded; the record format and verifier change.
- **Reviews:** one combined content and writing review; it found two verifier bypasses, recorded in the results.
- **Not run:** the `/code-review high` skill itself; the combined review stood in for it on this documentation change.
- **Still open:** a safe way to verify large output; memory, time and request limits on deployed Workers; real pages.
