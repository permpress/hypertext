# E10: Find out what the in-page walker may trust when a hostile page changed the DOM getters before it ran

| Field | Value |
|---|---|
| ID | `E10` |
| Status | `ongoing` |
| Plan | [packmein v1](../../plans/packmein-v1.md), sections 5.1, 5.7 and 9.1 |
| Depends on | None |
| ADRs | None |
| Branch | `docs/e10-clean-getters` |
| PR title | `docs(research): record E10 clean getters results` |
| Size | M |
| PR | — |

## Goal

Answer one question: when a hostile page has replaced prototype getters, built-ins or iterators before the in-page walker runs, what may the walker trust, and which of three options (saved getters, a pristine frame, accept and report) should [B10](../ready/B10-page-walker-and-bundle.md) build?

## Context

- [B10](../ready/B10-page-walker-and-bundle.md), open question "Pristine DOM getters": the question for the owner, and the options named there.
- [Hostile round trip](../../research/capture-engine/hostile-round-trip.md): "Read the DOM through saved prototype getters"; page code that replaces built-ins before the serializer runs was not tested.
- [Skeleton verification](../../research/capture-engine/skeleton-verification.md) and [nesting repair](../../research/capture-engine/nesting-repair.md): the E8 and E9 results, for the shape of the walker's output and of these pages.

## Scope

**In scope:** throwaway code on `spike/e10-clean-getters`, and a results page.

**Out of scope:** engine code; B10 itself; real pages; the reader for styles, form state and closed shadow roots.

## Target files

| File | Change |
|---|---|
| `spikes/clean-getters/ on the spike branch` | (new, never merged) walkers, attack corpus, runners |
| `docs/research/capture-engine/clean-getters.md` | (new) results |

## Steps

- [ ] Build walkers for each option and a corpus of hostile pages; compare each walk with the tree that CDP reads without running page code.
- [ ] Run the corpus in Chrome, then Firefox and WebKit; measure detection, cost on a 10,000-node page, and what legitimate prototype patchers break.
- [ ] Write the recommendation, what B10 must change under each option, and what was not tested; update the plan and B10.

## Edge cases (must be covered)

| Input | Expected |
|---|---|
| Replaced prototype accessors, iterators, built-ins and `Function.prototype` methods | Each measured against each option |
| Getters that answer differently on a second read, change the tree, throw, or return `document.all` | Measured |
| Frames that throw, lie or are poisoned on creation; CSP and Trusted Types | Measured for option (b) |
| Polyfill stand-ins | False positives of detection measured |

## Acceptance criteria

Pass: each option has a measured result per attack, in Chrome and in two other engines, with the walk compared against CDP's tree; the result states which attacks succeed silently, what detection catches, and what was not tested.

## Tests

None committed to `main`; the experiment is its own check.

## Verification

```sh
make check-docs
make ci
```

## Docs to update

The results page, the research README, the plan (section 9.1) and todo B10.

## Risks and open questions

Synthetic attacks are not a proof. The recommendation is the agent's reading and awaits the owner.

## Definition of done

- [ ] Claimed: first commit moved this file `ready/` -> `ongoing/` (this todo had no `ready/` file; the claim commit created it in `ongoing/`)
- [ ] Follows the applicable guidelines
- [ ] Both review rounds run per the task (first on Opus); findings and fixes in commit messages
- [ ] Prose drafted with `/writing` and reviewed with `/writing-review`
- [ ] `make check-docs` and `make ci` green
- [ ] Moved `ongoing/` -> `done/` in the last work commit; plan updated; Implementation Record added
