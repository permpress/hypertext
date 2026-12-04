# B7: Measure state, size, time and memory

| Field | Value |
|---|---|
| ID | `B7` |
| Status | `done` |
| Plan | [packmein v1](../../plans/packmein-v1.md), sections 7 and 9.2 |
| Depends on | B5g |
| ADRs | None |
| Branch | `test/b7-state-cost-measures` |
| PR title | `test(harness): measure state, size, time and memory` |
| Size | M |
| PR | — |

## Goal

Add the plan section 7.2 rows that [B5a](../done/B5a-live-page.md) to [B5g](B5g-pixels.md) leave out.

## Context

- [Plan](../../plans/packmein-v1.md), section 7.2: the measures and starting thresholds.

## Scope

**In scope:** form, dialog, shadow and canvas state; output size; time and peak memory.

**Out of scope:** real-page runs.

## Target files

| File | Change |
|---|---|
| `packages/harness/src/compare.ts` | add state scores |
| `packages/harness/src/cost.ts` | (new) size against unique resource bytes, time, peak memory |
| `packages/harness/test/cost.test.ts` | (new) |

## Steps

- [ ] Read reference state through the debugging interface.
- [ ] Compare output size with the sum of unique resource bytes.
- [ ] Record time and peak memory for each fixture.

## Edge cases (must be covered)

| Input | Expected |
|---|---|
| A saved file with a changed checkbox, closed dialog or blank canvas | Fails |
| A resource embedded twice, past the size limit | Fails the size measure |
| A run where memory cannot be read | Reported as missing, not as zero |

## Acceptance criteria

Correct files pass and each planted change fails.

## Tests

`node:test` with fixtures, offline; one case per edge case.

## Verification

```sh
make ci
```

## Docs to update

`docs/agents/commands.md` where commands change, and the plan.

## Risks and open questions

Browser test builds are not release browsers; record which ran.

## Definition of done

- [ ] Claimed: first commit moved this file `ready/` -> `ongoing/`
- [ ] Follows the applicable guidelines
- [ ] Both `/code-review` rounds run per `AGENTS.md`; findings and fixes in commit messages
- [ ] `/write-readable-code` run if code changed; findings fixed or explained, listed in commit messages
- [ ] Prose drafted with `/writing` and reviewed with `/writing-review`
- [ ] `make check` and `make test` green
- [ ] Moved `ongoing/` -> `done/` in the last work commit; plan updated; Implementation Record added

## Implementation Record

Done 2026-12-04.

- **Built:** `src/state.ts` (`readLiveState`, `readSavedState`), `compareState` in `src/compare.ts`, `src/cost.ts` (`readOutputSize`, `compareSize`, `measured`), `LoadedResource.bytes` and `PageResources.uniqueBytes`, the `state` fixture with a saved file, thresholds, `test/state.test.ts` and `test/cost.test.ts`.
- **State (proposal):** read from the DOM snapshot of one page that is also screenshotted. Each piece is a line of `kind:content`: `checkbox:` or `radio:` with `checked` or `unchecked`; `value:` and the value of any input that is not a checkbox, radio, button, submit, reset, image, password, hidden or file, and of a text area; `option:` and the label or text of each selected option; `dialog:open` or `closed` by its `open` attribute; and `canvas:` and a hash of the pixels in the canvas's box, or `outside` when the box is not in the screenshot. The values of password, hidden and file fields are left out, as they may be secrets. Shadow trees are in the snapshot, so a checkbox in one is read. Score `state`: within each kind, the share of the reference's lines that the saved page has in the same order (a longest common subsequence), so two controls that swap what they hold lose a line, and a control that the saver drops loses one line and shifts none; extra state costs nothing. Frames in other processes are read after those in the same process, so a saved file whose frames all share one process can order a kind differently; a kind spread over frames of both sorts may lose lines for it. Fixtures need 1; the plan sets nothing for real pages.
- **Canvas:** a saved file cannot run a script, so the `state` fixture's saved file keeps the `canvas` element and draws its content as a background image of data. The pixels in the box then match the live canvas exactly. Canvases inside frames are not read: their boxes are in the frame's own coordinates, not the screenshot's. A canvas outside the 800 by 600 viewport, once the scroll offset is taken off, reads `outside`, which says nothing of what is drawn; a canvas that is not shown has no line. A saver that replaces a canvas with an `img` of the same pixels loses the line.
- **Size (proposal):** the score `size` is the budget over the output size, at most 1. The budget is 1.6 times the bytes of the resources that the live page loaded, each of different bytes counted once, plus the markup, which is the saved file with each `data:` address cut down to its scheme (quoted, in `url(`, or bare, any case). Inline `<svg>` or base64 in a script string counts as markup, and so is not held to the budget. Fixtures need 1. The plan's real-page rule (median growth over 5% fails a pull request) compares runs and is not built here.
- **Time and memory (recorded, not gated):** `measured` runs a read and samples `ps` every 50 ms for the processes whose command line names the folder that holds the browser's profile. Memory is the sum of their resident sizes, which counts pages shared between processes more than once, so it overstates. When `ps` fails or no sample sees a process, memory is `undefined`, not zero. Measured on this machine (Chrome, headless, macOS, one run each): `text` 2611 ms, 1068 MB; `frames` 2708 ms, 1067 MB; `image` 2938 ms, 1054 MB; `state` 2855 ms, 1071 MB. Peak memory is not a peak of the browser's real use. The runs are on an installed Chrome, not a release build.
- **Acceptance:** the saved files of `state`, `image` and `font` pass; each planted change (an unchecked box, another text, another option, a closed dialog, an unchecked box in a shadow tree, a blank canvas) fails the state; the `image` file with its first image written twice fails the size; unreadable memory is missing.
- **Limits:** a closed shadow tree's state is read where the snapshot shows it; the memory is of one platform's `ps`; state set by focus, scroll or selection ranges is not read.
