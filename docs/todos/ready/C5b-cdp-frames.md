# C5b: Capture child frames, cross-origin ones included

> **On hold.** This todo needs two in-page todos of plan section 9.2, rows 11 onward, which are not written yet (the frames todo). It fixes how the walker marks an `iframe` element with its frame number. When they exist, add them to `Depends on` below and replace this banner with a line that names them. Until then `Depends on` is incomplete, and this banner overrides it (see the [todos README](../README.md)).

| Field | Value |
|---|---|
| ID | `C5b` |
| Status | `ready` |
| Plan | [packmein v1](../../plans/packmein-v1.md), sections 5.1, 7.1 and 9.4 (row C5b) |
| Depends on | C5a, C1b |
| ADRs | None |
| Branch | `feat/c5b-cdp-frames` |
| PR title | `feat(cdp): capture child frames, cross-origin ones included` |
| Size | M (planned 300 lines with tests; closed shadow roots are C5c) |
| PR | — |

## Goal

Make the Chrome route capture every child frame, including frames of other origins and frames inside them. This is the part of the gate that says "nested cross-origin frames" (plan section 8), and the part where the `frames` fixture expects `losses: []` on the `chrome` route.

## Context

- Plan section 5.1: "attach to every frame ... resolve closed shadow roots, copy state". Hooks the host supplies: "open a closed shadow root, capture a child frame". `packages/core/src/hooks.ts`: `CaptureFrame` yields items for one frame. `packages/core/src/records.ts`: `ElementOp.childFrame?: FrameId` ties an `iframe` element to a frame record.
- `packages/harness/fixtures/frames/fixture.json`: the page route expects `frame-unreadable`; the `chrome` route expects all three texts and no loss. The page is on the first origin, the middle frame on the second, and the inner frame on the first again.
- [Clean getters (E10)](../../research/capture-engine/clean-getters.md) and [B10](../done/B10-page-walker-and-bundle.md): the shadow todo "adds a page-world hook for closed shadow roots, which must run before page code". [E2](../../research/capture-engine/hostile-round-trip.md): "the serializer cannot see a closed shadow root from page script".
- [E3](../../research/capture-engine/byte-retrieval.md): an isolated-world script read all seven local frames, including `srcdoc`, sandboxed and two nested, with scripts on or off.
- C1b: frames in other processes are targets with sessions; frames that share a process are not, and are read through their parent session.

## Scope

**In scope:** one capture per frame, each in its own isolated world on its own session. Frame numbers assigned by the host, and the `childFrame` links. A depth limit and a cycle guard. Frames that cannot be read (`frame-unreadable`). Hostile frame cases.

**Out of scope:** resource bytes for frames (C6a, C6b treat each frame's requests by session); scrolling inside frames (C4's limit); `srcdoc` frames the hook cannot cover beyond what E10 recorded.

## Target files

| File | Change |
|---|---|
| `packages/cdp/src/frames.ts` | (new) `FrameTree`, numbering, `captureFrames` |
| `packages/cdp/src/driver.ts` | call it; join the per-frame streams |
| `packages/harness/test/cdp-capture-frames.test.ts` | (new) `frames` fixture and hostile frame cases |

## Steps

- [ ] Build the frame tree from `Page.getFrameTree` and from `Page.frameAttached` and `Page.frameDetached`; number frames in document order from 0 (the top). A frame in another process also has a session (C1b); a frame in the same process is read in its parent's session and its own context.
- [ ] For each frame, run the install script and the walk in that frame's own isolated world, as C5a does for the top. For a cross-origin frame this is a different session; the driver must never evaluate a frame's code in its parent.
- [ ] Link frames to elements. Proposal: ask CDP which element owns each frame (`DOM.getFrameOwner`), resolve it to an object in the parent's world, and ask the walker's registry for its node number. This needs the walker to keep an element-to-number map. The frames todo of row 11 settles whether the walker marks `childFrame` itself; adapt to it.
- [ ] Depth and cycles: stop at `limits.frameDepth` (default 8, D25 and D31); a frame past it is `frame-unreadable` with the loss, and the packer's own depth check is the second line. A frame list over 100,000 is a limit of core and not retested here.
- [ ] A frame whose session is gone, crashed or navigating when its turn comes is `frame-unreadable` with a loss `detail`; the capture goes on. A frame that finishes loading after the quiet wait is read as it stands, and C3's wait is not extended for it (stated, not silent: `detail` says "loaded late").
- [ ] Tests: the `frames` fixture, then the hostile cases below.

## Edge cases (must be covered)

| Input | Expected |
|---|---|
| `frames` fixture (A in B in A) | The `chrome` expectation: all three texts, `losses: []`, frame numbers 0, 1, 2 with the right parents, and the saved file passes the offline check |
| A cross-origin frame whose parent is itself cross-origin | Walked in its own session; text present |
| A sandboxed frame without `allow-scripts` | Read through its session; text present (E3 read sandboxed frames) |
| A frame that loads after the quiet wait | Read as it stands; loss detail "loaded late" |
| A frame that navigates between the quiet wait and its read | `frame-unreadable`, or the new document if the walk starts after the navigation; never a mix |
| A frame that crashes | `frame-unreadable`; the other frames are kept |
| Frames nested 12 deep | Frames past `frameDepth` are `frame-unreadable`; no hang |
| An `iframe` with `srcdoc` | Read as a frame; `about:srcdoc` URL recorded without the content in the address |
| An `iframe` pointing at the page itself (a loop) | Depth limit ends it; the cycle is in the loss detail |
| An `iframe` of an address the egress policy blocks (C8d) | `frame-unreadable` plus the resource entry as `blocked`; the capture goes on |
| `<object>` or `<embed>` holding a document | Treated as a frame only if the walker and CDP say so; otherwise the packer's rules apply (dropped with a loss) |

## Acceptance criteria

The `frames` fixture meets its `chrome` expectation with the product client. Each hostile row has a test. The report's `frame-unreadable` entries name which frame and why. No frame is evaluated in the world of its parent.

## Tests

At least 8 cases in `packages/harness/test/cdp-capture-frames.test.ts`. Planted fault: read a cross-origin frame through the parent's session, and show that the nested-frame test fails.

## Verification

```sh
node --test packages/harness/test/cdp-capture-frames.test.ts
make ci
```

## Docs to update

`packages/cdp/README.md`, `docs/agents/layout.md`, plan section 9.4 and, if the frames todo changed the walker's shape, section 5.1.

## Risks and open questions

- **Dependency on unwritten todos.** Named in the banner. If the frames todo makes the walker emit `childFrame` links itself, the element-owner step above is not needed.

## Definition of done

- [ ] Claimed: first commit moved this file `ready/` -> `ongoing/`
- [ ] Follows the applicable guidelines
- [ ] Both `/code-review` rounds run per `AGENTS.md`; findings and fixes in commit messages
- [ ] `/write-readable-code` run if code changed; findings fixed or explained, listed in commit messages
- [ ] Prose drafted with `/writing` and reviewed with `/writing-review`
- [ ] `make check` and `make test` green
- [ ] Moved `ongoing/` -> `done/` in the last work commit; plan updated; Implementation Record added
