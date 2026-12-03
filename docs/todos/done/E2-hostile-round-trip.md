# E2: Hostile page structures survive saving and re-reading

| Field | Value |
|---|---|
| ID | `E2` |
| Status | `done` |
| Plan | [packmein v1](../../plans/packmein-v1.md), section 9.1 |
| Depends on | None |
| ADRs | [0002](../../decisions/0002-mit-clean-implementation.md), [0003](../../decisions/0003-read-copyleft-source-for-ideas.md) |
| Branch | `docs/e2-hostile-round-trip` |
| PR title | `docs(research): record E2 hostile round trip results` |
| Size | M |
| PR | [#5](https://github.com/permpress/packmein/pull/5) |

## Goal

Answer one question: Can hostile page structures survive saving and re-reading?

## Context

- [Capture engine research](../../research/capture-engine/README.md): the design the experiment tests.

## Scope

**In scope:** throwaway code on a `spike/` branch, and a results page under `docs/research/capture-engine/`.

**Out of scope:** engine code, which starts after the experiments.

## Target files

| File | Change |
|---|---|
| `spikes/hostile-round-trip/` on `spike/e2-hostile-round-trip` | (new, never merged) experiment code |
| `docs/research/capture-engine/hostile-round-trip.md` | (new) results |

## Steps

- [x] Build local test pages and the smallest code that answers the question.
- [x] Run it, and record versions, commands, results and what was not tested.
- [x] Link the results from the research README and update the plan.

## Edge cases (must be covered)

| Input | Expected |
|---|---|
| Style text containing a closing style tag | Neutralized |
| Nesting that re-parses differently | Detected and rejected |

## Acceptance criteria

- Pass condition: No script, event handler or remote reference appears after re-parsing.
- If it fails: Tighten serializer rules.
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

- **Built:** throwaway code on branch `spike/e2-hostile-round-trip`; [results](../../research/capture-engine/hostile-round-trip.md).
- **Verdict:** partly. Tightened output stayed inert in Chrome; a `parse5` tree check alone is insufficient.
- **Reviews:** one combined content, writing and adversarial review; its findings are fixed or recorded.
- **Not run:** the `/code-review high` skill itself; the combined review stood in for it on this documentation change.
- **Still open:** a proven verifier outside browsers; Firefox, WebKit, Bun and Workers.
