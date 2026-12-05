# E10: Find out what the in-page walker may trust when a hostile page changed the DOM getters before it ran

> Decided: see D22 in the [plan](../../plans/packmein-v1.md).

| Field | Value |
|---|---|
| ID | `E10` |
| Status | `done` |
| Plan | [packmein v1](../../plans/packmein-v1.md), sections 5.1, 5.7 and 9.1 |
| Depends on | None |
| ADRs | None |
| Branch | `docs/e10-clean-getters` |
| PR title | `docs(research): record E10 clean getters results` |
| Size | M |
| PR | [#42](https://github.com/permpress/packmein/pull/42) |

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

- [x] Build walkers for each option and a corpus of hostile pages; compare each walk with the tree that CDP reads without running page code.
- [x] Run the corpus in Chrome, then Firefox and WebKit; measure detection, cost on a 10,000-node page, and what legitimate prototype patchers break.
- [x] Write the recommendation, what B10 must change under each option, and what was not tested; update the plan and B10.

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

- [x] Claimed: first commit moved this file `ready/` -> `ongoing/` (this todo had no `ready/` file; the claim commit created it in `ongoing/`)
- [x] Follows the applicable guidelines
- [x] Both review rounds run (first on Opus, second independent, also Opus); findings and fixes in commit messages
- [x] Prose drafted with `/writing` and reviewed with `/writing-review`
- [x] `/write-readable-code` not run: no code reached `main`
- [x] `make check-docs` and `make ci` green
- [x] Moved `ongoing/` -> `done/` in the last work commit; plan updated; Implementation Record added

## Implementation Record (2026-12-05)

- **Built:** throwaway code on branch `spike/e10-clean-getters` (commit `42a6e43`, pushed, never merged); [results](../../research/capture-engine/clean-getters.md).
- **Verdict:** partly. Of 66 hostile pages, naive reads were silently wrong on 25. Getters saved before page code ran, behind a frozen hook object, read the true tree on all 66 in Chrome 158, Firefox 159 and WebKit 27.2 (every attack ran after the hook, so this tests the call and storage rules, not the hook's reach), in 3 to 4 ms on 10,000 nodes; an unfrozen hook was silently replaced by a page in the one Chrome run tried. Saved late, they were wrong on 32 (28 flagged, 4 silent); a pristine frame read the true tree on 50 (late) and was silently wrong on 2, and a capturing `load` listener poisoned it even with its methods saved early. A page using Proxy getters in both realms passed every late check. Recommended, awaiting the owner: save getters at the early hook, run the Chrome route's walk in an isolated world, and report possible tampering for late injection with a `getters-replaced` loss. Not tested: real libraries and pages, the packer in a poisoned realm, DOM clobbering, injection under CSP, frames the hook does not cover, and extension worlds.
- **Recommended, awaiting the owner:** save getters at the early hook; run the Chrome route's walk in an isolated world; for late injection keep the late save, add checks and report `getters-replaced`; do not build the frame as a source of truth. B10 stays as drafted.
- **Found on the way:** Playwright's `evaluate` returns nothing on a page whose `Array.prototype[Symbol.iterator]` was replaced, so Firefox and WebKit runs report through `console.log`. A first draft of the walker included the test frame in the tree it read; the frame is now removed before the walk. The first polyfill run compared against the wrong tree (script text differs per page) and was rerun.
- **Not tested:** real libraries and pages, the packer and verifier in a poisoned realm, DOM clobbering, injection under CSP, extension worlds, an early frame at document start, closed shadow roots with an `attachShadow` hook, Safari.
- **Reviews:** `/write-readable-code` not run, as no code reached `main`. The first Opus review found the unfrozen hook, a wrong claim about frame lookup by index, weak native-code checks, unreachable attacks and several figures; the walker was changed and the matrix rerun in all three engines. A second independent Opus review followed.
- **Still open:** the owner's decision, and the walker-side attack set for the packer.
