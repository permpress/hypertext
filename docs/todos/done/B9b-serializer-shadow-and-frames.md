# B9b: Serialize shadow roots and nested frames

| Field | Value |
|---|---|
| ID | `B9b` |
| Status | `done` |
| Plan | [packmein v1](../../plans/packmein-v1.md), sections 5.1, 5.7 and 9.2 (row 9) |
| Depends on | B9a |
| ADRs | [0004](../../decisions/0004-split-packages-under-packmein-scope.md) |
| Branch | `feat/b9b-shadow-and-frames` |
| PR title | `feat(core): serialize open shadow roots and sandboxed srcdoc frames` |
| Size | M (planned 250 to 350 lines, tests included) |
| PR | [#47](https://github.com/permpress/packmein/pull/47) |

## Goal

Extend `serializeFrame` so a host with a shadow root is written as a declarative open shadow root, and an `iframe` with a captured child frame is written as a sandboxed `srcdoc` frame, with the child's own tree nested in the parent's tree.

## Context

- [E1 result](../../research/capture-engine/offline-output.md): `srcdoc` frames with `sandbox=""` and their own policy render in Chromium, Firefox and WebKit; bare fragment links inside such frames break (`#t` loads the parent file in WebKit), so they become `about:srcdoc#id` (plan 5.7). `@font-face` inside shadow roots fails everywhere; moving it out is part of the style work, not this todo.
- [E2 result](../../research/capture-engine/hostile-round-trip.md): "Serializer rules" rows for `srcdoc`, `shadowrootmode` and nested frames. An exact tree match must include each `srcdoc`, and a closed declarative shadow root is never written.
- [B9a](B9a-serializer-documents.md): the scaffold, the tree types and the rules this todo extends.

## Scope

**In scope:** `ShadowOp` handling; `childFrame` handling with a depth limit; fragment link rewriting inside frames; the loss for an unreadable frame.

**Out of scope:** capturing frames or opening closed roots (hosts do that: [B10](../ready/B10-page-walker-and-bundle.md) defines the hooks); moving `@font-face` rules out of shadow trees (row 11); slotting and `slot` assignment checks beyond writing the attributes.

## Target files

| File | Change |
|---|---|
| `packages/core/src/serialize.ts` | `SerializeContext` gains `frames` and `depth`; shadow and frame writing |
| `packages/core/src/frames.ts` | (new) `frameOps` grouping helper, if `serialize.ts` would pass 400 lines |
| `packages/core/test/serialize-shadow.test.ts`, `serialize-frames.test.ts` | (new) |

## Output rules

```ts
// added to SerializeContext
frames: ReadonlyMap<FrameId, { frame: FrameRecord; ops: readonly NodeOp[] }>
frameDepth: number   // from CaptureOptions.limits.frameDepth, DEFAULT_FRAME_DEPTH (8) if unset
```

- **Shadow root.** The host's element is written with, as its first child, `<template shadowrootmode="open">` holding the shadow children, then the light children. The tree gives the host a `template` child element with attribute `shadowrootmode="open"` and `content` holding the shadow children. `ShadowOp.mode: 'closed'` is written as `open`. A shadow root on an element that cannot host one (the parser attaches shadow roots only to custom elements and to `article aside blockquote body div footer h1 h2 h3 h4 h5 h6 header main nav p section span`) is dropped with `element-dropped`; its children are not written.
- **Frame.** An `iframe` with `childFrame` is written as `<iframe sandbox="" srcdoc="…">` where the value is the child's own `html`, escaped as an attribute value. The tree element carries both the `srcdoc` attribute and `srcdoc`: the child's `TreeDocument`. Kept attributes: `id`, `class`, `title`, `name`, `width`, `height`. Everything else is dropped, including `src`, `srcdoc`, `sandbox`, `allow`, `allowfullscreen`, `csp`, `credentialless`, `referrerpolicy` and `loading`. An `iframe` has no children.
- **Unreadable frame.** Every `iframe` without a `childFrame`, or whose `childFrame` has no entry in `frames`, or whose child root is not `html`: write the `iframe` with the full scaffold of B9a and an empty body as its `srcdoc` (an empty string would parse as a quirks-mode document and fail the verifier), and report `frame-unreadable`.
- **Depth.** The top document is depth 0; a frame inside it is depth 1. `frameDepth` is the deepest depth at which a captured child is written, so with `frameDepth: 1` a frame at depth 2 is replaced by the empty scaffold (itself at depth 2 in the tree), written as an unreadable frame, with `frame-unreadable` and the depth in the detail. The verifier takes its limit from the intended tree (B9d), so the two never disagree.
- **Fragment links in frames.** In a frame at depth 1 or more, `href="#id"` becomes `href="about:srcdoc#id"`. At depth 0 it stays as written. `ResourceUse` tokens from child frames join the parent's `uses`, and the one counter in the context keeps tokens unique.
- Each child document gets the same scaffold as the top one, including its own policy and prefetch tags (E1: both the parent and the child carry them).

## Steps

- [x] Add `frames` and `frameDepth` to the context and `DEFAULT_FRAME_DEPTH` as a constant exported from `index.ts`. Append any new loss code to `LOSS_CODES` (`frame-unreadable` is already there).
- [x] Write shadow handling, then frame handling, with one function each.
- [x] Rewrite fragment links by depth.
- [x] Write the tests.

## Edge cases (must be covered)

| Input | Expected |
|---|---|
| Open shadow root on a `div`, light child `span` | `<div><template shadowrootmode="open">…</template><span>…</span></div>`; tree matches |
| `ShadowOp` with mode `closed` | Written as `open` |
| Shadow root on `input` or `a` | Dropped with its children; `element-dropped` |
| A page `template` with `shadowrootmode="closed"` and an inner `img onerror` | Dropped (B9a), and the attribute never reaches the output |
| Two nested shadow roots (host inside a shadow tree) | Both written; trees nest through `content` |
| `iframe` with a child frame containing text and an `img` resource use | `srcdoc` holds the child's document; the token appears once, inside `srcdoc`; `uses` has it |
| An `srcdoc` value containing `"`, `&`, `<` | Escaped once; the tree's `srcdoc` attribute holds the unescaped child `html`; its nested tree matches the child's own tree |
| Frame inside frame inside frame (depth 3) | Three nested `srcdoc`; each level escapes again |
| Depth limit 1 with a frame at depth 2 | Written as an unreadable frame; `frame-unreadable` |
| `iframe` text child `</iframe><img src=x onerror=1>` | No child written |
| `iframe src="http://remote/"` with no `childFrame` | `src` dropped; unreadable-frame output |
| `a href="#t"` at depth 0, and inside a frame | `#t`, and `about:srcdoc#t` |
| `a href="about:srcdoc#t"` from the page inside a frame | Dropped, as B9a drops every page `about:` address; only the rewrite of `#t` produces one |
| A `srcdoc` attribute on a `div` | Dropped (not an iframe) |
| A page string containing the token prefix, inside a child frame | Prefix chosen over all frames' strings |

## Acceptance criteria

Every row passes. For a document with a shadow root and a frame, `tree` and `html` come from one walk, and nested trees equal the child frames' own `tree` values.

## Tests

`node:test` on Node and Bun, at least 15 cases. The browser proof that the nested output parses to these trees is in [B9d](../ready/B9d-browser-verifier.md) and [B9e](../ready/B9e-hostile-cases.md).

## Verification

```sh
pnpm exec knip
make ci
```

## Docs to update

The plan, section 9.2.

## Risks and open questions

- **Closed roots written open.** The saved file has no script, so the page cannot read the root through `mode`, but the mode in the file differs from the page's. No loss is reported; the owner may want one.
- **`DEFAULT_FRAME_DEPTH` of 8 is decided (D25).** The owner chose one set of limits on every route for now; the Chrome step may override it per route.
- **Cross-origin frames.** Whether the child frame's records exist is the host's job. The unreadable-frame path is the only one tested here; real cross-origin frames come with the Chrome step and the frames todo of row 11.
- **Amends B9a.** B9a's rule for `about:` addresses stands; this todo adds the one rewrite that writes them.
- **Tokens inside nested `srcdoc` (E8).** Tokens at depth 3, 8 and 10 were replaced and loaded with the same tree as the verifier read, in three engines. Escaping the token again at each level changes nothing, because tokens are letters and digits. No change to this todo follows.
- **Exactness of nested `srcdoc` parsing.** A browser parses `srcdoc` as a document with its own quirks mode. [B9d](../ready/B9d-browser-verifier.md) must parse each `srcdoc` string with the same parser settings; E2 compared 221 frames in one Chrome build only.
- **Nesting repair and frames (D21).** The owner accepted repair of three classes (see the [E9 results](../../research/capture-engine/nesting-repair.md)). Each `srcdoc` frame is its own document, and [B9g](../ready/B9g-nesting-repair.md) repairs it through the one loop over the whole skeleton, following `srcdoc` steps in the path. Repair inside declarative shadow roots was not tested, so nesting inside one stays refused. This todo is unchanged: it writes nesting as recorded.

## Definition of done

- [x] Claimed: first commit moved this file `ready/` -> `ongoing/`
- [x] Follows the applicable guidelines
- [x] Both `/code-review` rounds run per `AGENTS.md`; findings and fixes in commit messages
- [x] `/write-readable-code` run if code changed; findings fixed or explained, listed in commit messages
- [x] Prose drafted with `/writing` and reviewed with `/writing-review` (the author ran the review on the Implementation Record and README text; no second reader)
- [x] `make check` and `make test` green
- [x] Moved `ongoing/` -> `done/` in the last work commit; plan updated; Implementation Record added

## Implementation Record (2026-12-05)

### What was built

- `serializeFrame` now writes shadow roots and frames. A host that a parser accepts (the listed built-in elements and valid custom element names) gets `<template shadowrootmode="open">` as its first child, whatever the page's mode was. A host that cannot take a root loses it, with `element-dropped`. An `iframe` with a readable `childFrame` becomes `<iframe ... sandbox="" srcdoc="...">` holding the child's own document, and the tree carries the child's `TreeDocument` in `srcdoc`. Fragment links in frames become `about:srcdoc#id`.
- `DEFAULT_FRAME_DEPTH` (8) and `MAX_FRAME_DEPTH` (64) are exported from `limits.ts`. `SerializeContext` gained `frames` and `frameDepth`, and the new `FrameInput` type holds a frame's records.
- Code moved to keep each module under 800 lines: `source.ts` (copying and checking operations, building the source tree) and `text.ts` (escaping). `rules.ts` gained `IFRAME_ATTRIBUTES`, `SHADOW_HOST_ELEMENTS` and `canHostShadowRoot`; `iframe` left `EMBEDDING_ELEMENTS`.
- Tests: 45 new cases in `serialize-shadow.test.ts`, `serialize-frames.test.ts` and `rules.test.ts`, and the random test now generates shadow roots. The old B9a tests that expected shadow roots and iframes to be dropped were removed. No browser check ran; [B9d](../ready/B9d-browser-verifier.md) and [B9e](../ready/B9e-hostile-cases.md) prove that Chrome reads the nested output as these trees.

### Deviations from the todo

- A frame's `ignored` records (its stylesheets and form state) travel in an optional `FrameInput.ignored`, so a child frame reports `style-dropped` and `state-dropped` like the top frame.
- A frame is written once. A second `iframe` that names the same frame, or a frame that names itself or an ancestor, is written as an unreadable frame with the reason `frame already written`. This ends cycles and stops one frame from being copied many times.
- `frameDepth` must be an integer from 0 to 64, or `serializeFrame` throws `INVALID_INPUT`. The 64 is our own number, set so that nesting cannot grow the call stack without bound; the todo names none.
- Three limits hold across all frames of one call, not per frame. Elements share one nesting limit of 512, because the writer recurses and a chain of frames each 500 levels deep overflowed the call stack in a test. A child frame that goes past it is written as an unreadable frame; the top document still throws. Operations and the records that are not written (stylesheets, state) share one limit of 100,000. The output limit counts every nested copy of a document, and `maxSkeletonLength` must now be an integer from 1 to 2^27. The numbers are the existing ones, in line with the plan's single set of limits for every route.
- A second shadow root on one host, a malformed child frame, and a child frame whose records throw when read all throw `INVALID_INPUT`, as a malformed top frame does. A missing entry, a root that is not `html`, a missing `childFrame`, the depth limit, nesting past the shared limit and a reused frame give an unreadable frame instead.
- An `iframe` loses its element children with `invalid-nesting-dropped` and its text silently, because no browser shows that text. A shadow root on an `iframe` is dropped with `element-dropped`.
- The `frames` map entries are `{ frame, ops, ignored? }`, and `frameDepth` is required in `SerializeContext`; the caller passes `DEFAULT_FRAME_DEPTH` when the options set none.
- No changeset: the owner decided so, and the published surface of `@packmein/core` grows.

### How each open question was treated

- Closed roots written open: no loss is reported, as the todo says. A closed root is indistinguishable from an open one in the saved file; the owner may still want a loss.
- Default depth of 8: decided by D25 (one set of limits on every route for now).
- Cross-origin frames: only the unreadable path is tested; the host supplies the child records.
- Tokens inside nested `srcdoc`, nesting repair (D21): unchanged, as the todo says. Nesting inside a shadow root is written as recorded, and a parser reads a `template` in its own insertion mode, so B9g must not assume that body rules apply there.
- B9a's flagged items: shadow content now has a kind and a depth, and `iframe` is written. `frame` and `frameset` stay dropped. Not handled and still open: the serializer accepts any lowercase alphanumeric token prefix (B9c must use `chooseTokenPrefix`), and a `meta` with `charset` drops its other attributes with no loss.

### Reviews

- The first Opus review ran twice, because the first run stalled and the second report arrived later. Together they found a call-stack overflow across frames, a memory bound that grew with frame depth, a getter read twice on a child frame, a loop over a huge `ignored` array, an unchecked `maxSkeletonLength` and a missing loss for a root on an `iframe`. All were fixed with tests. One claim was wrong: escaping does not grow fivefold per level. Growth is linear, and a test now writes eight nested empty frames at the default depth.
- A fresh reader found ten readability issues, among them wrapped bodies without braces, two names that hid side effects, an unnamed node id 0 and a repeated integer check. We fixed all but three. The `depth` wording stays with one comment, the labels in `rules.ts` comments (E1, E2) are the file's habit, and `readFrameInput` still returns `ops` beside the document, to keep one read of the input.
- A second Opus review, run on the fixed diff, found no active content or token forgery. It found a CPU cost with no limit across frames (ignored records), a shared nesting limit that failed a whole capture, errors from a throwing operation getter that were not `PackmeinError`, a missing check for the frames map, and a shadow root that skipped the depth check. All five are fixed with tests. Two findings are left open: the node budget reads `ops.length` before the copy (a Proxy array could report two lengths, which a page cannot send), and an element's start tag is built before its length is checked (a B9a behaviour outside this change).

### Still open

- The packer (B9c), the browser verifier (B9d), the hostile cases (B9e, B9f) and the nesting repair (B9g). The verifier must read real shadow roots: `DOMParser` ignores `shadowrootmode`, so it cannot see a host that `canHostShadowRoot` accepted wrongly.
- Moving `@font-face` out of shadow trees belongs to the style work of row 11.
- `packages/harness` does not use the serializer yet.
