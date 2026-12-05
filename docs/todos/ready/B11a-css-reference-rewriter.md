# B11a: Rewrite the references in a piece of CSS, by token

| Field | Value |
|---|---|
| ID | `B11a` |
| Status | `ready` |
| Plan | [packmein v1](../../plans/packmein-v1.md), sections 5.7, 6 and 9.2 (row 11 onward, the styles todo); decisions D24 and D28 |
| Depends on | B9a |
| ADRs | [0002](../../decisions/0002-mit-clean-implementation.md), [0003](../../decisions/0003-read-copyleft-source-for-ideas.md) |
| Branch | `feat/b11a-css-reference-rewriter` |
| PR title | `feat(core): rewrite the references in CSS by token` |
| Size | M planned (about 300 lines of source, 500 of tests). B9a to B10 ran 3 to 6 times their plan, so expect L; the split from B11b and B11c is already made, so do not add more to this one |
| PR | — |

## Goal

Add one pure function to `@packmein/core`. It reads CSS text with the `css-tree` tokenizer and returns segments (`CssSegment[]`, B8). Each `url()` and string address that a route can map to a handle becomes a handle, and anything else that could load or break out is neutralized. Nothing calls it from the serializer yet; [B11b](B11b-serializer-writes-stylesheets.md) does.

## Context

- Plan section 6: `css-tree` tokenizer in core. Section 5.7: remove what cannot be embedded; allow a loaded resource only as `data:`.
- [E2 serializer table](../../research/capture-engine/hostile-round-trip.md): "Scan CSS by tokens, with escapes decoded; neutralize `@import`, remote strings, and `var()`, `attr()` or `if()` inside image functions" (pattern replacement let requests through); "Join all text of a `style` element before rewriting"; leave no `<` in style text that could open markup. 2,515 of 4,000 random sheets made a request before the rewrite and none after.
- [E8, CSS section](../../research/capture-engine/skeleton-verification.md): a token is written only as `url("data:<type>;base64,<token>")` with a double quote; other forms were rejected by the anchor. The page's own relative `url()` made a `file:` request, so the rewriter must remove it.
- [B8](../done/B8-record-and-report-types.md): `CssSegment = string | { resource }`; `RECORD_LIMITS.textLength` bounds a string segment.
- [B5e](../done/B5e-resources.md) `packages/harness/src/css.ts`: the harness's own CSS tokenizer; the rewriter must not import from the harness.

## Scope

**In scope:** the `css-tree` dependency; `rewriteCss` and its types in `packages/core/src/css.ts`; the context of each reference (`image`, `font`, `other`); tests with a fake resolver.

**Out of scope:** writing `style` elements ([B11b](B11b-serializer-writes-stylesheets.md)); the verifier's own CSS check ([B11c](B11c-verifier-checks-css.md)); reading sheets from a page ([B11d](B11d-walker-reads-stylesheets.md)); fetching bytes ([B12b](B12b-page-fetch-and-images.md)); computed styles.

## Target files

| File | Change |
|---|---|
| `packages/core/package.json`, `pnpm-lock.yaml` | `css-tree` at an exact version at least seven days old |
| `packages/core/src/css.ts` | (new) `rewriteCss`, `CssReference`, `CssRewrite` |
| `packages/core/src/records.ts`, `items.ts`, `limits.ts` | `CssSegment` object form gains `context`; the item copy and the bounds check read it |
| `packages/core/src/index.ts` | export the three names (knip flags an export no test or file reads) |
| `packages/core/test/css.test.ts`, `css-random.test.ts` | (new) edge-case rows; seeded random sheets |
| `docs/agents/layout.md`, `packages/core/README.md` | name the module and the dependency |
| `scripts/check-licenses.mjs` allow-list, if it needs a line | `css-tree` (MIT), `mdn-data` (CC0-1.0), `source-map-js` (BSD-3-Clause) |

## The exported names

Shapes are proposals.

```ts
export type CssReferenceContext = 'image' | 'font' | 'other'
export interface CssReference { address: string; context: CssReferenceContext }
export interface CssRewrite { segments: CssSegment[]; neutralized: string[] }
/**
 * `baseUrl` resolves a reference; `handleFor` decides whether the route can supply its bytes.
 * Without `baseUrl`, or when `handleFor` returns undefined, the reference is neutralized.
 */
export function rewriteCss(
  css: string,
  options: { baseUrl?: string; handleFor?: (reference: CssReference) => ResourceHandle | undefined },
): CssRewrite
```

## Rules (proposals unless a source is named)

- A `url()` token or a string inside `image-set()`, `-webkit-image-set()`, `src()` and `cross-fade()` is a reference. Its context is `font` inside an `@font-face` `src` descriptor, `image` elsewhere, and `other` for `@namespace`. A resolved handle is written as the segment `{ resource, context }` (this todo widens `CssSegment` so that the object form carries `context: 'image' | 'font'`); the serializer writes the text around it (B11b). Quotes and spaces of the original are dropped.
- A neutralized reference becomes `url("data:,")`, an empty data address that loads nothing and keeps the declaration valid, so the cascade is unchanged. In `@font-face` it fails to load and the next `src` entry applies. Proposal; the alternative, removing the declaration, can change which rule wins.
- `@import` is removed whole. A route that wants an imported sheet inlines it before calling (B11d). `@charset` is removed.
- `var()`, `attr()` and `if()` inside an image function: neutralized (E2). Custom property values that hold `url()` tokens are rewritten like any other, since the tokens are the same.
- Legacy loaders (`expression()`, `behavior`, `-moz-binding`) are removed with their declaration.
- Every `<` becomes `\3c ` and every `-->` and `<!--` is covered by it, so style text cannot open markup (E2). Comments are kept as inert text only if they hold no `<`.
- Escapes are decoded before a name is compared, so `u\72l(` and `\75rl(` are `url(`.
- A string segment never passes `RECORD_LIMITS.textLength`; the function splits at a token boundary.
- An unterminated string, comment or `url(` at the end of the text is closed, not passed on (a closed `url(` is neutralized).

## Steps

- [ ] Check the licences of `css-tree` and its dependencies with `scripts/check-licenses.mjs`; pick an exact version at least seven days old; confirm that the tokenizer imports without the large data files (unverified; if it does not, record the bundle size and ask the owner before accepting it, since the injected bundle includes core).
- [ ] Write `css.ts` on the tokenizer only, with null-prototype scratch objects and no recursion (the code also runs in the injected bundle under E10's call rules).
- [ ] Write the edge-case tests, then a seeded generator in the style of E2's 4,000 sheets.
- [ ] Re-export and document.

## Edge cases (must be covered)

| Input | Expected |
|---|---|
| `a{background:url(x.png)}` with a resolver that returns `h1` | `a{background:`, `{resource:'h1'}`, `}` as three segments; address resolved against `baseUrl` |
| The same with no `baseUrl` | `url("data:,")`; `neutralized` lists the address |
| `u\72l(//evil.test/x)`, `URL( "x" )`, `url(x y)` (a bad-url token) | Neutralized in each case |
| `image-set("a.png" 1x, url(b.png) 2x)` | Both strings and the url are references |
| `@import url(x.css); @import "y.css" layer(z);` | Both removed |
| `@font-face{src:local(Foo),url(f.woff2) format("woff2")}` | `local()` kept; the url is a `font` reference |
| `background:image-set(var(--a) 1x)` and `url(attr(x))` | Neutralized |
| `content:"url(not-a-reference)"` and `/* url(x) */` | Left as written, not references |
| `</style><script>` and `<!--` in a string or comment | `<` written as `\3c `; no `<` in any output segment |
| A 2.5 MiB sheet of plain rules | Several string segments, none over the limit, joined text equal to the input |
| `\0`, a lone surrogate, a text ending inside a string | No throw; closed output |
| 2,000 seeded random sheets | No output string contains `@import`, a `url(` that is not `url("data:,")`, an unresolved reference or `<`; joined segments re-tokenize to the same token count outside references |

## Acceptance criteria

`rewriteCss` meets every row above on Node and Bun. It imports nothing from Node or a browser. `make ci` passes, including the licence and unused-code checks.

## Tests

`packages/core/test/css.test.ts` (one case per row, plus the context of each reference) and `css-random.test.ts` (2,000 seeds, the same property check as E2). No browser: the effect of the output in Chrome is proved by [B11b](B11b-serializer-writes-stylesheets.md) with the harness's resource and style measures and the offline check. Planted fault: change one rule to skip the escape decoding and show the `u\72l(` case fail.

## Verification

```sh
node --test packages/core/test/css.test.ts packages/core/test/css-random.test.ts
make ci
```

## Docs to update

`docs/agents/layout.md`, `packages/core/README.md`, and plan section 6 (state that `css-tree` is now in core) and section 9.2.

## Risks and open questions

- **Bundle size.** The page bundle carries core. If `css-tree`'s tokenizer pulls in the syntax data, the injected script grows; measure it and say so in the PR. Alternative: a hand-written tokenizer, which the plan did not choose. The owner decides if the cost is high.
- **Neutral value.** `url("data:,")` is our proposal. A Chrome check in B11b must confirm that it makes no request in each engine.
- **No `calc()` or `var()` evaluation.** A reference built at run time from custom properties is lost by design (neutralized only inside image functions; elsewhere it is left, and a page that builds a `url()` from `var()` outside one cannot load it anyway).
- **Cascade layers and `@import` conditions** are inlined by the route, not here. See E11.

## Definition of done

- [ ] Claimed: first commit moved this file `ready/` -> `ongoing/`
- [ ] Follows the applicable guidelines
- [ ] Both `/code-review` rounds run per `AGENTS.md`; findings and fixes in commit messages
- [ ] `/write-readable-code` run if code changed; findings fixed or explained, listed in commit messages
- [ ] Prose drafted with `/writing` and reviewed with `/writing-review`
- [ ] `make check` and `make test` green
- [ ] Moved `ongoing/` -> `done/` in the last work commit; plan updated; Implementation Record added
