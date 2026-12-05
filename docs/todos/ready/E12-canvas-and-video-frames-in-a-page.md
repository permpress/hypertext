# E12: Find out what a page can read from a canvas or a video frame

> Research first. [B16](B16-canvas-to-image.md) needs this result before it chooses between a synchronous read and a host hook.

| Field | Value |
|---|---|
| ID | `E12` |
| Status | `ready` |
| Plan | [packmein v1](../../plans/packmein-v1.md), sections 5.1 and 9.2 (row 11 onward) |
| Depends on | None |
| ADRs | None |
| Branch | `docs/e12-canvas-and-video-frames` |
| PR title | `docs(research): record E12 canvas and video frame results` |
| Size | M (a results page of about 150 lines; spike code stays on its branch) |
| PR | — |

## Goal

Answer one question: when a script runs inside a page, after the page drew its canvases, which canvases and video frames can it turn into image bytes, and how does it tell a blank result from a real one?

## Context

- Plan section 5.1: the host supplies a hook that turns an element into an image, and "images taken after the copy are flagged and checked for change". [B10](B10-page-walker-and-bundle.md) types `ElementToImage` only.
- [B7](../done/B7-state-and-cost-measures.md): the harness reads a canvas as a hash of the pixels in its box, and a saver that swaps the canvas for an `img` loses the line.
- The `state` fixture holds a 2D canvas drawn by a script.
- [E3](../../research/capture-engine/byte-retrieval.md): the canvas export tested there was a blank canvas the script created, not a page canvas.

## Scope

**In scope:** throwaway code on `spike/e12-canvas-frames`, and a results page.

**Out of scope:** the todo that builds the capture ([B16](B16-canvas-to-image.md)); a screenshot route through Chrome (the Chrome step).

## Target files

| File | Change |
|---|---|
| `spikes/canvas-frames/` on the spike branch | (new, never merged) pages, readers, runner |
| `docs/research/capture-engine/canvas-and-video-frames.md` | (new) results |
| `docs/research/capture-engine/README.md` | add the page |

## Steps

- [ ] Build pages with: a 2D canvas, a canvas tainted by a cross-origin image, a WebGL canvas with `preserveDrawingBuffer` true and false, a WebGL2 canvas, a `bitmaprenderer` canvas, a canvas transferred to a worker (`OffscreenCanvas`), a canvas with a device pixel ratio of 2, a canvas inside a shadow tree and a frame, and a `video` with and without a `poster`, same-origin and cross-origin.
- [ ] For each, try `toDataURL`, `toBlob` and `drawImage` into a new canvas, in the same task as the draw and in a later task, in Chrome 158, Firefox 159 and WebKit 27.2.
- [ ] Record which calls throw, which return a blank image, and whether a blank can be told from a drawn one (an all-transparent test, a hash of a known blank).
- [ ] Record the cost: time and bytes for a 4096 by 4096 canvas, and whether `toDataURL` blocks the page.
- [ ] State the recommendation: the synchronous read, the `elementImage` hook, or both, and what the report says for the cases that stay blank.

## Edge cases (must be covered)

| Input | Expected |
|---|---|
| WebGL canvas read in a later task | Result says whether it is blank in each engine |
| Tainted canvas | The call that throws is named, and the walker's fallback |
| `OffscreenCanvas` placed on a page canvas | Whether the page can read it |
| A canvas of 0 by 0 | Recorded |
| Video frame of a cross-origin video | Whether any read works |

## Acceptance criteria

The page states, per canvas kind and engine, what is readable, how a blank is detected, and the cost, with one recommended design for B16. Unknowns are listed.

## Tests

None in the repository.

## Verification

```sh
make check
```

## Docs to update

`docs/research/capture-engine/README.md` index, and the plan's section 9.1 row for E12 (record the result).

## Risks and open questions

- Blank detection may be impossible for WebGL. If so, B16 reports a risk loss for every such canvas, and the owner decides whether that makes the file `partial`.
- A video's current frame as a poster is a feature the plan does not name. Proposal: this spike only records whether it can work; the owner decides later whether to build it.

## Definition of done

- [ ] Claimed: first commit moved this file `ready/` -> `ongoing/`
- [ ] Follows the applicable guidelines
- [ ] Both `/code-review` rounds run per `AGENTS.md`; findings and fixes in commit messages
- [ ] `/write-readable-code` run if code changed; findings fixed or explained, listed in commit messages
- [ ] Prose drafted with `/writing` and reviewed with `/writing-review`
- [ ] `make check` and `make test` green
- [ ] Moved `ongoing/` -> `done/` in the last work commit; plan updated; Implementation Record added
