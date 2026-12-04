# B5g: Score the pixels of a saved file

| Field | Value |
|---|---|
| ID | `B5g` |
| Status | `done` |
| Plan | [packmein v1](../../plans/packmein-v1.md), sections 7.1, 7.2 and 9.2 |
| Depends on | B5f |
| ADRs | [0002](../../decisions/0002-mit-clean-implementation.md), [0004](../../decisions/0004-split-packages-under-packmein-scope.md) |
| Branch | `test/b5g-pixels` |
| PR title | `test(harness): compare the pixels of saved files` |
| Size | M (planned) |
| PR | — |

## Goal

Fail a saved file whose screenshot differs from the live page.

## Context

- [Plan](../../plans/packmein-v1.md), section 7.2: differing pixels.

## Scope

**In scope:** screenshots of both, a pixel score, and a last run of every deletion.

**Out of scope:** state, size, time and memory measures ([B7](B7-state-and-cost-measures.md)) and real-page runs.

## Target files

| File | Change |
|---|---|
| `packages/harness/src/reference.ts`, `compare.ts`, `thresholds.ts` | pixels |
| `packages/harness/test/compare.test.ts` | pixel cases |

## Steps

- [ ] Take both screenshots at one viewport and scale.
- [ ] Score differing pixels.
- [ ] Run each deletion against every measure.

## Edge cases (must be covered)

| Input | Expected |
|---|---|
| Images of different size | Fails, not a crash |
| A recoloured block | Fails |

## Acceptance criteria

Correct files pass every measure and each deletion fails one.

## Tests

`node:test` with fixtures, offline; at least one case for each edge case.

## Verification

```sh
make ci
```

## Docs to update

`docs/agents/commands.md`, `docs/agents/layout.md` and `AGENTS.md` where commands or folders change.

## Risks and open questions

Decoding screenshots without a new dependency is untried. Thresholds are proposals; record the measured noise.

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

- **Built:** `src/png.ts` (a PNG decoder on `node:zlib`, no new dependency: 8-bit grey, grey with alpha, RGB and RGBA, not interlaced, all five filters); `src/pixels.ts` (`readLivePixels`, `readSavedPixels`); `comparePixels` in `src/compare.ts`; thresholds in `src/thresholds.ts`; `ReadOptions` (`readResources`, `readPixels`) shared by `watchPage`, `watchIsolated` and `openLivePage`; `test/pixels.test.ts` and `test/deletions.test.ts`.
- **One viewport and scale:** a page read for pixels sets `Emulation.setDeviceMetricsOverride` to 800 by 600 at a scale of 1 before it navigates, and the screenshot is of the viewport only, taken after the snapshot, so animations are as stopped for the boxes.
- **Score (proposal):** `pixels` is the share of pixels that are the same: a fixture allows no difference in any channel, a real page up to 8 of 255 (the anti-aliasing of a font or image that is drawn again; not measured on a real page). Images of different sizes score 0.
- **Thresholds (proposals, from the plan):** fixtures 0.999 ("near zero" differing); real pages 0.99, and 0.95 as the floor below which a page always fails; between the two, a person reviews. `pixelVerdict` turns a score into pass, review or fail; no real-page run uses it yet.
- **Measured noise:** every fixture read live twice gave identical pixels, byte for byte, so the fixture threshold of 0.999 and a tolerance of 0 are not for noise. The saved file of `shadow` drew its slotted and nested text blue until it was fixed, and the pixels showed it where the text and boxes did not; it now colours only the one paragraph, inline.
- **Last run of every deletion:** `test/deletions.test.ts` cuts each block, image, `@font-face` rule, font rule and style rule of the `stylesheet` fixture, and each frame, from the saved file of every fixture and requires at least one of text, resources, boxes and pixels to fail. The paragraph that the `stylesheet` fixture hides is not cut, as removing what is never shown is no loss.
- **What the pixels alone can and cannot tell (measured):** of 22 deletions, text, resources or boxes failed every one; the pixels failed alone for none of them. Ten of them, such as one `li`, one nested paragraph or one image, left 0.9973 to 0.9978 of the pixels equal, which a real page passes at 0.99. So on real pages the pixels back up the other measures and catch what they cannot (a colour, as a test of the `shadow` fixture shows); they cannot stand as the gate alone.
- **Limits:** a blinking text caret, and a live address with a `#fragment` against a file opened at the top, can differ between two reads of the same page; a page drawn in one colour is an error and not a reference; the viewport only, not the page below it; one device scale; no colour management; real pages with animation that does not stop, video or canvas may need a larger tolerance, not measured.
