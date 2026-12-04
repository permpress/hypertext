# B5d: Read text inside frames of other origins

| Field | Value |
|---|---|
| ID | `B5d` |
| Status | `done` |
| Plan | [packmein v1](../../plans/packmein-v1.md), sections 7.1, 7.2 and 9.2 |
| Depends on | B5c |
| ADRs | [0002](../../decisions/0002-mit-clean-implementation.md), [0004](../../decisions/0004-split-packages-under-packmein-scope.md) |
| Branch | `test/b5d-frame-text` |
| PR title | `test(harness): measure the text inside frames` |
| Size | M (planned) |
| PR | — |

## Goal

Read and score the text of nested frames, including those from the other origin.

## Context

- [Offline run](../done/B4b-offline-browser.md): one session does not see frames in another process.
- [Opening a live page](../done/B5a-live-page.md): the live `frames` fixture showed this, and failed loads inside such a frame go unnoticed.

## Scope

**In scope:** frame text in order, a saved file for the `frames` fixture, a deleted frame, and failed loads that the page is not told of.

**Out of scope:** resources inside frames ([B5e](B5e-resources.md)).

## Target files

| File | Change |
|---|---|
| `packages/harness/src/reference.ts` | read every frame |
| `packages/harness/fixtures/frames/saved.html` | (new) |

## Steps

- [ ] Prove again that the browser reaches only the fixture server if its switches change.
- [ ] Delete each frame of the correct file and expect a failure.

## Edge cases (must be covered)

| Input | Expected |
|---|---|
| Content only inside a frame, nested or from the other origin | Measured |
| A frame that cannot be read | Reading fails |
| Error status or failed load inside a frame of the other origin | Opening fails |
| A body that never ends in such a frame | Opening fails |
| A failed load of a service worker or a worklet | Opening fails |

## Acceptance criteria

The correct file passes and each deleted frame fails.

## Tests

`node:test` with fixtures, offline; at least one case for each edge case.

## Verification

```sh
make ci
```

## Docs to update

`docs/agents/commands.md`, `docs/agents/layout.md` and `AGENTS.md` where commands or folders change.

## Risks and open questions

Reading frames of another site may need a Chrome switch that changes how the page runs.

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

- **How frames are reached:** Chrome 158 ignored `--disable-site-isolation-trials` and `--disable-features=site-per-process`: with both, the frame on the other origin was still a target of its own. So the harness attaches to it. `src/frames.ts` follows each `iframe` target, and the frames inside it, with `Target.setAutoAttach` (waiting for the debugger), enables the page's domains in its session and lets it run. No switch of the browser changed.
- **Text:** `snapshotTree` holds the snapshot of the page and of each such frame, keyed by the `backendNodeId` of the element that holds it (`DOM.getFrameOwner`). `visibleText` puts the text of a frame where its element stands, and shows it only as far as the element is shown. A shown `iframe` or `frame` with no page read fails the read; an `object` or `embed` with none is no text.
- **Loads in frames of other processes:** events of every session are now keyed by session and request, since two processes may number requests alike. An error status, a failed load or a body that never ends in the frame on the other origin fails the opening. The secret search covers the strings of those frames too.
- **Service workers:** `ServiceWorker.workerErrorReported` fails the opening (a script that is missing or imports a missing script), and service workers of the page's origins are attached from the browser, so that what they load is seen. A service worker that loads nothing but itself opens. An attached worker that went away before it was set up is not a failure. A paint worklet already failed through the page; the audio worklet was not shown to fetch in headless Chrome, so it is untested.
- **Dedicated and shared workers:** unchanged: they still fail the opening, as their script never ends for the page.
- **Saved file:** `fixtures/frames/saved.html` is the three texts in nested `srcdoc` frames, built by `savedFramesPage` in `test/offline-helpers.ts`, which a test compares with the file. It passes the offline check and every score; deleting the middle frame, or the inner one, fails `kept`.
- **Moved:** `serving`, `stalling` and `assertStillLoading` moved from `open-live.test.ts` to `offline-helpers.ts`; `serving` takes extra files.
- **Review changes:** a frame that navigates to another process or that the page removes after the load is skipped, not fatal; the page's own load event alone ends the wait for the load, as a frame's no longer does it; a frame attached while the others are read fails the read. A test for each reproduces the fault, and the one for the load event was seen failing without its fix.
- **Limits:** a `loading="lazy"` frame that has not loaded has an empty page in the same process, and its text is left out without a failure; a crash of a frame's own session is not watched and ends at the time limit; only frames of the page are followed; a frame inside a service worker is not. The frame test cases use pages the test writes, not a real site. Chrome's own words for a closed target ("navigated or closed") decide that a worker went away.
