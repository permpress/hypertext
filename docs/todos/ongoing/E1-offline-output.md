# E1: Saved files work offline in three browser engines

| Field | Value |
|---|---|
| ID | `E1` |
| Status | `ongoing` |
| Plan | [packmein v1](../../plans/packmein-v1.md), section 9.1 |
| Depends on | None |
| ADRs | [0002](../../decisions/0002-mit-clean-implementation.md), [0003](../../decisions/0003-read-copyleft-source-for-ideas.md) |
| Branch | `docs/e1-offline-output` |
| PR title | `docs(research): record E1 offline output results` |
| Size | M |
| PR | — |

## Goal

Answer one question: Do saved files work offline in Chromium, Firefox and WebKit?

## Context

- [Capture engine research](../../research/capture-engine/README.md): the design the experiment tests.

## Scope

**In scope:** throwaway code on a `spike/` branch, and a results page under `docs/research/capture-engine/`.

**Out of scope:** engine code, which starts after the experiments.

## Target files

| File | Change |
|---|---|
| `spikes/offline-output/` on `spike/e1-offline-output` | (new, never merged) experiment code |
| `docs/research/capture-engine/offline-output.md` | (new) results |

## Steps

- [ ] Build local test pages and the smallest code that answers the question.
- [ ] Run it, and record versions, commands, results and what was not tested.
- [ ] Link the results from the research README and update the plan.

## Edge cases (must be covered)

| Input | Expected |
|---|---|
| A saved file with a remote image behind the policy | Attempt counted as a failure |
| A sandboxed frame with its own remote reference | Detected |

## Acceptance criteria

- Pass condition: Zero network requests; data fonts, inline frames and declarative shadow trees render.
- If it fails: Change the output form.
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

- [ ] Claimed: first commit moved this file `ready/` -> `ongoing/`
- [ ] Follows the applicable guidelines
- [ ] `/code-review` run per `AGENTS.md`; findings and fixes in commit messages
- [ ] `/writing-review` run on any prose
- [ ] `make check` and `make test` green
- [ ] Moved `ongoing/` -> `done/` in the last work commit; plan updated; Implementation Record added
