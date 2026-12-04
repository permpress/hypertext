# B5e: Score the visual resources a saved file keeps

| Field | Value |
|---|---|
| ID | `B5e` |
| Status | `done` |
| Plan | [packmein v1](../../plans/packmein-v1.md), sections 7.1, 7.2 and 9.2 |
| Depends on | B5d |
| ADRs | [0002](../../decisions/0002-mit-clean-implementation.md), [0004](../../decisions/0004-split-packages-under-packmein-scope.md) |
| Branch | `test/b5e-resources` |
| PR title | `test(harness): score the resources a saved file keeps` |
| Size | M (planned) |
| PR | — |

## Goal

Find the images and fonts a live page shows and fail a saved file that misses one, weighted by area.

## Context

- [Plan](../../plans/packmein-v1.md), section 7.2: missing visual resources, weighted by area.

## Scope

**In scope:** resource reading and scoring, saved files for the `image`, `font` and `stylesheet` fixtures, and deletions.

**Out of scope:** size against resource bytes ([B7](B7-state-and-cost-measures.md)).

## Target files

| File | Change |
|---|---|
| `packages/harness/src/reference.ts`, `compare.ts`, `thresholds.ts` | resources |
| `packages/harness/fixtures/<name>/saved.html` | (new) |

## Steps

- [ ] Read the resources through the debugging interface.
- [ ] Score missing resources by area.
- [ ] Delete each image, font and stylesheet in turn and expect a failure.

## Edge cases (must be covered)

| Input | Expected |
|---|---|
| Images of different size | Fails, not a crash |
| A font that fails to load | Fails |
| A resource used only inside a shadow tree or frame | Measured |

## Acceptance criteria

Correct files pass and each deletion fails.

## Tests

`node:test` with fixtures, offline; at least one case for each edge case.

## Verification

```sh
make ci
```

## Docs to update

`docs/agents/commands.md`, `docs/agents/layout.md` and `AGENTS.md` where commands or folders change.

## Risks and open questions

How to weigh a font by area is unsettled. Thresholds are proposals; record the measured noise.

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

- **Built:** `src/resource-reads.ts` reads, while the page is open, the bytes of each finished image and font request and the text of each style sheet (Chrome's `CSS` domain, which also gives inline and imported sheets); `src/resources.ts` boils them down; `compareResources` in `src/compare.ts` and the thresholds in `src/thresholds.ts` score them; `saved.html` for the `image`, `font` and `stylesheet` fixtures; `test/resources.test.ts`.
- **What a resource is:** an image or a font is found by the SHA-256 of its bytes, not by its address, as a saved file holds the bytes inside `data:` addresses. `data:` images and fonts show up in the network events like any, with a readable body.
- **Weights (proposals):** an image weighs the area of its `img` box; a font weighs the area of the boxes of text that name its family in `font-family`, the family being the one its `@font-face` rule gives. A font that no text names weighs 0, and so cannot be missed. Fonts of one family each carry the whole family's area.
- **Style is a score of its own:** `styles` is the share of the live page's declarations (`selector{property:value}`, white space normalized, addresses dropped) that the saved page still has. A saved file rewrites the text of a style sheet, so no hash would match. Rules inside other rules, such as media queries, and `@import` and `@font-face` are not read. This is not in the plan's table, which names only resources; its threshold is a proposal.
- **Thresholds:** fixtures 1 and 1; real pages 0.99 and 0.99 (the plan gives at most 1% missing for resources). All proposals.
- **Measured noise:** every fixture read live twice gave the same result once the declarations are sorted. Chrome reports an imported sheet before or after the one that imports it, so they were sorted.
- **Acceptance:** each saved file passes the offline check and both scores; cutting each image, each `@font-face` rule and each style rule in turn fails one. An image of another bytes and size fails without a crash; a corrupt font fails; an image in a shadow tree, and in a frame on the other origin, is measured (weight 1600).
- **Review fixes:** style is read by a small tokenizer (`src/css.ts`) that keeps `url(data:...;base64,...)` and strings whole and keeps the condition of an at-rule; a redirected image or font is found by every address it had; a family weight is split among its fonts, each counted once; the heaviest copy of a repeated resource is the one kept; resources of no weight are counted. 
- **Limits:** background images, `picture` sources other than the one shown, SVG sprites, and fonts made with `new FontFace` (no `@font-face` rule, so weight 0) are not scored. Opening with `readResources` adds the `DOM` and `CSS` domains, so a page opened for text only is unchanged.
