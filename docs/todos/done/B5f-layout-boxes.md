# B5f: Score where a saved file puts its boxes

| Field | Value |
|---|---|
| ID | `B5f` |
| Status | `done` |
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

## Implementation Record

Done 2026-12-03.

- **Built:** `src/page-documents.ts` (the documents of a page and the box of each laid-out node, shared with `resources.ts`); `src/boxes.ts` (`boxesOf`, `readLiveBoxes`, `readSavedBoxes`); `compareBoxes` in `src/compare.ts`; limits and thresholds in `src/thresholds.ts`; `test/boxes.test.ts`.
- **A box:** each laid-out element, and each box of text, with an area and `visibility: visible`, read from the same snapshot as the text and taken with animations stopped (finite ones at their end, endless ones at their start, as for the text). Frames and shadow trees are in the snapshot, so their boxes are read in place.
- **Matching (proposal):** each box of the reference is paired with the nearest unpaired box of the saved page of the same kind (`<TAG>`, or `text:` and the collapsed text), so a box added early does not shift the rest. It is kept when its corner and its size are each within the limit. Two scores: `boxes`, the share of the area of the reference's innermost boxes (those with no read box inside) that are kept, as boxes that hold others would count the same area again; and `placed`, the share of all boxes, of both pages, that are kept, which fails a fixture for a box lost, moved or added. Boxes that are hidden (visibility, opacity zero, content-visibility hidden, or inside such a box) are not read, by the same rule as the text (now in `page-documents.ts`). A live page with no box is an error.
- **Limits and thresholds (proposals, from the plan):** fixtures: limit 1 px, score 1. Real pages: limit 2 px, score 0.97. Neither is calibrated on a real page yet.
- **Measured noise:** two reads of every fixture, and of an animated page, gave the same boxes, so the fixture limit needs no allowance for noise.
- **Saved files:** the saved file of `frames` gained the sizes of its two frames, as its boxes did not match without them. The other five fixtures' saved files matched as they were.
- **Acceptance:** each saved file keeps every box; a 5 px shift fails each; a box moved or grown inside a frame fails.
- **Limits:** one viewport, the default one. The boxes of a frame are in its own coordinates, and the frames of other processes are read after those of the same process, so the order of frames can differ between a live page and a saved file; matching by nearest box lessens the harm, but two frames of one kind of box that swap places are not told apart. Boxes of text are matched by their text, so a changed word counts as a lost box, which the text score also shows. A box of wrapped text is one box with the union of its lines.
