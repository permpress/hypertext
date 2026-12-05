# E9: Find out whether repairing nesting that HTML cannot express is safe and worth it

> Decided: see D21 in the [plan](../../plans/packmein-v1.md).

| Field | Value |
|---|---|
| ID | `E9` |
| Status | `done` |
| Plan | [packmein v1](../../plans/packmein-v1.md), sections 5.7 and 9.1, decision D16 |
| Depends on | None |
| ADRs | None |
| Branch | `docs/e9-nesting-repair` |
| PR title | `docs(research): record E9 nesting repair results` |
| Size | M |
| PR | [#40](https://github.com/permpress/packmein/pull/40) |

## Goal

Answer one question: where a live page holds nesting that HTML cannot express, can the packer repair the node, report a loss, and verify again, without opening a new hole, and is the repair worth it?

## Context

- [Hostile round trip](../../research/capture-engine/hostile-round-trip.md): the serializer rules, and the opinion that repair was untested.
- [B9a](../ready/B9a-serializer-documents.md): open question 2 asks whether to refuse such pages or repair them.
- Plan decision D16 and section 5.7: "repair inexpressible nesting with a reported loss".
- [Browserless verification](../../research/capture-engine/browserless-verification.md): the narrow output form, which forbids such nesting by grammar.

## Scope

**In scope:** throwaway code on `spike/e9-nesting-repair`, and a results page.

**Out of scope:** engine code; repair without a parser; shadow roots and frames; author CSS.

## Target files

| File | Change |
|---|---|
| `spikes/nesting-repair/ on the spike branch` | (new, never merged) catalogue, repairs, loop, runners |
| `docs/research/capture-engine/nesting-repair.md` | (new) results |

## Steps

- [x] Build a catalogue of trees a live page can hold, and measure which survive serialize and re-parse in Chrome, Firefox and WebKit.
- [x] Try each candidate repair (wrap, split, retag to `div` or `span`, move out, drop) in a loop that ends at an exact tree match; score text, boxes and pixels with the harness measures.
- [x] Attack it: hostile payloads at nesting defects, four orderings, files loaded with no policy; check what repairs change besides looks.
- [x] Write the recommendation, and update the plan, B9a and the todos it touches.

## Edge cases (must be covered)

| Input | Expected |
|---|---|
| `p` with `div`, `table` with `div`, `a` in `a`, `form` in `form`, `button` in `button`, `li` outside a list, heading in heading | Each measured and classed |
| Script-built DOM that the parser would re-nest | Measured, with a source-parsed twin for each kind |
| `noscript`, `template`, comments, NUL, lone surrogates, names HTML cannot spell | Measured |
| A repair that does not converge | Reported, not released |

## Acceptance criteria

Pass: the catalogue and each repair are measured in three engines; a repair is judged safe only if the repaired tree re-parses to exactly itself and no repair changes where code or remote references end up. The result states pass, fail or partly, and what was not tested.

## Tests

None committed to `main`; the experiment is its own check.

## Verification

```sh
make check-docs
make ci
```

## Docs to update

The results page, the research README, the plan, and todos B9a, B9b, B9d, B9e and B9f.

## Risks and open questions

Passing synthetic tests is not a proof; the results say so. The recommendation is the agent's reading and awaits the owner.

## Definition of done

- [x] Claimed: first commit moved this file `ready/` -> `ongoing/` (this todo had no `ready/` file; the claim commit created it in `ongoing/`)
- [x] Follows the applicable guidelines
- [x] Both review rounds run per `AGENTS.md` (first on Opus); findings and fixes in commit messages
- [x] `/write-readable-code` not run: no code reached `main`
- [x] Prose drafted with `/writing` and reviewed with `/writing-review`
- [x] `make check-docs` and `make ci` green
- [x] Moved `ongoing/` -> `done/` in the last work commit; plan updated; Implementation Record added

## Implementation Record (2026-12-04)

- **Built:** throwaway code on branch `spike/e9-nesting-repair`; [results](../../research/capture-engine/nesting-repair.md).
- **Verdict:** partly. 177 of 416 catalogued trees re-parse to a different tree in Chrome 158. A loop of serialize, parse and repair reached an exact match on all 177 (and on 1,159 of 1,159 random trees), but three classes are recommended for repair, because they keep their visible text: a `p` closed by a block (split), table parts (wrap) and an element inside itself or `li`, `dd`, `dt`, `option`, `rt` (split the parent around the inner node, or turn it into a `span`). In 418 hostile runs with the filter first, nothing reloaded was active in three engines; unfiltered, unverified output held active content in 29 runs; this does not isolate repair.
- **Recommended, awaiting the owner:** repair those three classes, keep refusing the rest, and keep the exact match as the only gate. B9a stays as drafted; a later repair todo needs the parser that B9d brings.
- **Found on the way:** two bugs in the spike's own repairs (a hoist that moved nodes out of `body`, and cascades that cycled); both fixed and all numbers rerun. Chrome did not finish laying out a script-built `span` and `p` chain 300 deep.
- **Acceptance gap:** the cross-engine check covered 5 of 12 strategies, not each repair as the criterion says.
- **Not tested:** real pages, repair from rules without a parser, shadow roots and frames, author CSS, pages above a few hundred nodes, Safari and release Firefox, real clicks.
- **Reviews:** `/write-readable-code` not run, as no code reached `main`. Review rounds are listed in the PR.
- **Still open:** the owner's decision, a locator that names the right node for foster-parented content, and real-page frequencies.
