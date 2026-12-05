# B11d: Read stylesheets from a live page into records

> Depends on research: [E11](E11-css-source-in-a-page.md) fixes where the walker reads CSS from. The steps below assume its recommendation (the CSSOM text) and say where a different result changes them.

| Field | Value |
|---|---|
| ID | `B11d` |
| Status | `ready` |
| Plan | [packmein v1](../../plans/packmein-v1.md), sections 5.1, 5.7 and 9.2 (row 11 onward, the styles todo); decisions D22, D24 and D28 |
| Depends on | B10, B11b, B11e, B12b, B13, B14, E11 |
| ADRs | None |
| Branch | `feat/b11d-walker-reads-stylesheets` |
| PR title | `feat(browser): read stylesheets and inline styles from a page into records` |
| Size | L planned (about 400 lines of source, 600 of tests); expect more. Split off the `@import` inlining into B11f if the diff passes 900 lines |
| PR | — |

## Goal

After this todo the `stylesheet` fixture, captured through the bundle in Chrome, produces a file that scores 1 on text, resources, styles, boxes and pixels, with `styles` loss-free and no `style-dropped` in the report. The walker emits `StylesheetRecord`s for every scope it reads, and `snapshot` turns their CSS into segments with handles through `rewriteCss`.

## Context

- Plan section 5.1: "one synchronous copy of live state". The sheet text is read in that copy; resource bytes come after, through the hook ([B12b](B12b-page-fetch-and-images.md)). Section 5.7: `@font-face` leave shadow trees (that is [B12d](B12d-fonts.md), not here).
- [B10](B10-page-walker-and-bundle.md): the walker reads through saved getters and null-prototype state (E10 call rules); it records `style` elements as written and a `snapshot` that takes no hooks. [B13](B13-shadow-trees.md) and [B14](B14-frames.md) leave one call site per root and per document for the sheet reader.
- [B11a](B11a-css-reference-rewriter.md), [B11b](B11b-serializer-writes-stylesheets.md), [B11e](B11e-inline-style-attributes.md): the rewriter and the serializer. [E11](E11-css-source-in-a-page.md): the source.
- Harness: `packages/harness/fixtures/stylesheet/` (a linked sheet with an `@import`, a custom property and a hidden element), the styles measure of `resources.ts`.

## Scope

**In scope:** `readSheets(root)` in `packages/browser/src/walk-styles.ts`; `StylesheetRecord.base` (the address that relative references resolve against; proposal) in core; resolving the references of each sheet in `snapshot` with `rewriteCss` and the hook; inlining `@import` rules with their media, layer and supports conditions; document, shadow root, frame and adopted sheets; `style` attributes read as `{ css }` values; losses for sheets that cannot be read.

**Out of scope:** the `fonts` option ([B12d](B12d-fonts.md)); computed styles (the plan names none; proposal: out); `:hover` and other state; print-only rules beyond keeping `media`.

## Target files

| File | Change |
|---|---|
| `packages/core/src/records.ts`, `items.ts` | `StylesheetRecord` gains `base: string` (copy and bounds check) |
| `packages/browser/src/walk-styles.ts` | (new) reads the sheets of one root through saved getters |
| `packages/browser/src/walk.ts` | calls `readSheets` per document, shadow root and frame; element `style` attributes become `{ css }` |
| `packages/browser/src/getters.ts` | save `styleSheets`, `adoptedStyleSheets`, `cssRules`, `cssText`, `href`, `media`, `disabled`, `ownerNode` descriptors |
| `packages/browser/src/snapshot.ts` | after the walk, `resolveStylesheets`: for each record call `rewriteCss` with `handleFor` that registers the address with the fetch hook |
| `packages/harness/test/snapshot-style.test.ts` | (new) end-to-end on the fixtures below |
| `packages/harness/fixtures/css-sources/` | (new) `page.html`, `fixture.json`, `saved.html`: constructed sheet, `insertRule`, nested `@import` with `media`, `@layer`, background image, `image-set()` |
| `docs/agents/layout.md`, `packages/browser/README.md` | document it |

## What it does (proposals unless E11 says otherwise)

- **Order.** Sheets of a root in `styleSheets` order, then adopted sheets; one record each; `owner` is the node id of the `style` or `link` element, absent for adopted.
- **Text.** The rules' `cssText` joined, as one string segment, with `@import` rules replaced by the imported sheet's rules inside `@media <media>` (and `@layer`, `@supports` if present). A disabled sheet and a sheet whose `media` never matches are kept with their `media`; a `disabled` sheet is skipped.
- **Base.** `sheet.href` for a linked sheet, the document's `baseURI` for `style` elements and adopted sheets.
- **Cross-origin sheet whose rules throw.** The record is not emitted; the report gets `resource-unreadable` for the sheet address (the route has no bytes; the Chrome step's host supplies them through `fetchResource` with kind `stylesheet`). In the page route this is expected, and the fixture's `page` route says so.
- **References.** `rewriteCss(text, { baseUrl: base, handleFor })`; `handleFor` returns a handle named from the absolute address and asks the hook to fetch it. A reference that the hook fails on stays a handle; the packer reports it (`resource-unreadable`).
- **Inline styles.** The `style` attribute's text is a `{ css }` value after the same step.
- **Limits.** A sheet over `RECORD_LIMITS.textLength` is split into segments at rule boundaries; over 100,000 rules throws `INVALID_INPUT` naming `nodes`.
- **Getters.** All reads go through saved getters; the page cannot swap `cssText` (E10). A page that replaced `CSSStyleSheet.prototype.cssRules` before install is flagged as `getters-replaced`, like any native getter.

## Steps

- [ ] Record the E11 result's source and base rule at the top of this file before starting (if E11 recommends fetched text, replace "Text" above and depend on the fetch hook for sheets).
- [ ] Add `base` to `StylesheetRecord`; update tests of core.
- [ ] Write `walk-styles.ts` and the getters; add the call sites.
- [ ] Write `resolveStylesheets` and connect it to the hook of B12b.
- [ ] Make the `stylesheet` fixture pass; then add `css-sources`.
- [ ] Repeat the E10 attack matrix for the new getters (replaced `cssRules`, `cssText`, `styleSheets`).

## Edge cases (must be covered)

| Input | Expected |
|---|---|
| `stylesheet` fixture (linked sheet with `@import`) | Records hold both sheets' rules; scores 1; no losses in the page route |
| `@import url(x.css) screen and (min-width: 1px)` | The imported rules appear inside `@media screen and (min-width: 1px)` |
| Constructed and adopted sheet in a shadow root | Record with `scope` of that root and no `owner` |
| A rule added with `insertRule` after load | Present in the text (CSSOM) |
| Cross-origin sheet without CORS | `resource-unreadable`, record absent |
| A `style` element with `media="print"` | Kept with `media`; not applied on screen; boxes unchanged |
| A `url()` that the hook cannot fetch | Handle kept; `resource-unreadable`; the declaration uses the neutral address |
| `style` attribute with a relative `url()` | `{ css }` with a handle |
| `getComputedStyle` replaced by the page | No effect: the walker never calls it |
| A sheet of 3 MiB | Several segments; still scores 1 |

## Acceptance criteria

`stylesheet` and `css-sources` pass every harness measure and the offline check through the bundle, in the isolated Chrome. The report has no `style-dropped` for any of them. The E10 attacks on the new getters read the same rules as the harness.

## Tests

The end-to-end file above plus unit cases for `resolveStylesheets` with a fake hook (at least 20 cases overall). Measures: styles (declarations) and resources by hash and area, boxes, pixels, text, offline. Planted fault: make `readSheets` skip adopted sheets and show `css-sources` fail the styles score.

## Verification

```sh
node --test packages/harness/test/snapshot-style.test.ts
make ci
```

## Docs to update

Plan sections 5.7 and 9.2 (D24's replacement is complete), `docs/agents/layout.md`, `packages/browser/README.md`.

## Risks and open questions

- **E11 may change the source.** If the CSSOM text loses rules the harness reads, the fixture will say so. Not decided.
- **`StylesheetRecord.base`** is our proposal; the alternative is to resolve addresses in the walker, which would put the tokenizer in the synchronous copy.
- **Cross-origin sheets in a page** are lost. The owner may prefer that the page route refuse the call; our reading is partial output with a loss.
- **Order with `link` sheets loaded late** is the browser's `styleSheets` order, which is cascade order.

## Definition of done

- [ ] Claimed: first commit moved this file `ready/` -> `ongoing/`
- [ ] Follows the applicable guidelines
- [ ] Both `/code-review` rounds run per `AGENTS.md`; findings and fixes in commit messages
- [ ] `/write-readable-code` run if code changed; findings fixed or explained, listed in commit messages
- [ ] Prose drafted with `/writing` and reviewed with `/writing-review`
- [ ] `make check` and `make test` green
- [ ] Moved `ongoing/` -> `done/` in the last work commit; plan updated; Implementation Record added
