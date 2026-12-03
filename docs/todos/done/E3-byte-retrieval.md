# E3: Measure how often Chrome hands over resource bytes

| Field | Value |
|---|---|
| ID | `E3` |
| Status | `done` |
| Plan | [packmein v1](../../plans/packmein-v1.md), section 9.1 |
| Depends on | None |
| ADRs | [0002](../../decisions/0002-mit-clean-implementation.md), [0003](../../decisions/0003-read-copyleft-source-for-ideas.md) |
| Branch | `docs/e3-byte-retrieval` |
| PR title | `docs(research): record E3 byte retrieval results` |
| Size | M |
| PR | [#6](https://github.com/permpress/packmein/pull/6) |

## Goal

Answer one question: How often can Chrome hand over bytes, with scripts or cookies off?

## Context

- [Capture engine research](../../research/capture-engine/README.md): the design the experiment tests.

## Scope

**In scope:** throwaway code on a `spike/` branch, and a results page under `docs/research/capture-engine/`.

**Out of scope:** engine code, which starts after the experiments.

## Target files

| File | Change |
|---|---|
| `spikes/byte-retrieval/` on `spike/e3-byte-retrieval` | (new, never merged) experiment code |
| `docs/research/capture-engine/byte-retrieval.md` | (new) results |

## Steps

- [x] Build local test pages and the smallest code that answers the question.
- [x] Run it, and record versions, commands, results and what was not tested.
- [x] Link the results from the research README and update the plan.

## Edge cases (must be covered)

| Input | Expected |
|---|---|
| Cached, redirected and framed resources | Recorded per method |
| Cookies blocked | No cookie sent or stored, verified at the test server |

## Acceptance criteria

- Pass condition: Share recorded per method; a throwaway isolated-world script still reads the page.
- If it fails: Revise the fetch order or options.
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

- **Built:** throwaway code on branch `spike/e3-byte-retrieval`; [results](../../research/capture-engine/byte-retrieval.md).
- **Verdict:** byte retrieval and isolated-world read pass; cookies off partly passes.
- **Reviews:** one combined content and writing review; its findings are fixed.
- **Not run:** the `/code-review high` skill itself; the combined review stood in for it on this documentation change.
- **Still open:** cookies off on supplied endpoints and Browser Run; other platforms and browsers.
