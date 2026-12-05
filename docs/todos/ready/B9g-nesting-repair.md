# B9g: Repair three classes of nesting that HTML cannot express, behind the exact tree match

| Field | Value |
|---|---|
| ID | `B9g` |
| Status | `ready` |
| Plan | [packmein v1](../../plans/packmein-v1.md), sections 5.2, 5.7, 9.1 (E9) and 9.2 (row 9), decisions D16 and D21 |
| Depends on | B9c, B9d |
| ADRs | [0005](../../decisions/0005-verify-saved-files-in-a-browser.md) |
| Branch | `feat/b9g-nesting-repair` |
| PR title | `feat(core): repair three classes of nesting that HTML cannot express` |
| Size | M (planned 350 to 400 lines, tests included; if it passes 400, split the `writeTree` refactor into a todo that comes first) |
| PR | — |

## Goal

When the browser reads a tree that differs from the one the serializer intended, and the difference falls in one of three accepted classes, repair the intended tree, write it again and verify again. Release only on an exact tree match. Refuse everything else, as B9a does.

## The owner's decision

On 2026-12-04 the owner answered "yes" to "Do you accept repairing those three classes and refusing the rest?" (plan decision D21). The classes:

1. **A `p` closed by a block.** Split the `p`.
2. **Table parts.** Wrap a missing or misplaced part in the element the parser expects. E9 names `tbody`, `tr` and `td`; this todo starts with `tbody` and `tr` (see the open questions).
3. **An element inside itself, or closing its own kind.** This covers `a`, `form`, `button`, headings, `li`, `dd`, `dt`, `option` and `rt`. Split the parent around the inner node, or retag the inner node to `span`.

Everything else stays refused. The exact tree match is the only gate. The loss codes are `nesting-repaired` (new here) and the existing `invalid-nesting-dropped` (B9a; this todo does not add to it).

## Context

- [E9 results](../../research/capture-engine/nesting-repair.md): the classes, the recipes, "Per class, a different repair wins", the step counts, and the recommendation this todo builds. Read "Recommendation (opinion)" and "Real pages, static rules, other builds and the owner's browsers were not tested" first.
- [E9 todo](../done/E9-nesting-repair.md): the experiment's scope and its code, which is on a branch that is never merged.
- [B9a](../done/B9a-serializer-documents.md): the serializer, the tree types, the filter rules and the refusal this todo narrows. [B9b](../done/B9b-serializer-shadow-and-frames.md): `srcdoc` frames.
- [B9c](../done/B9c-spooling-packer.md): `pack`, where the loop sits. [B9d](../done/B9d-browser-verifier.md): `matchTrees`, the `path` grammar, and `parseTree`, which parses without running script or loading anything.
- [B9e](../done/B9e-hostile-cases.md) and [B9f](B9f-hostile-generated-trees.md): the cases whose expectations change.

## Scope

**In scope:** a writer that derives the HTML from the tree; the class test and recipes; the loop and its step cap; the `nesting-repaired` loss; wiring into `pack`; tests against Chrome.

**Out of scope:** nesting outside the three classes (refused); repair inside declarative shadow roots (refused, untested); names, attributes and characters (B9a); repair without a parser; CSS (row 11); dropping content as a fallback.

## Target files

| File | Change |
|---|---|
| `packages/core/src/tree.ts` | add `writeTree` |
| `packages/core/src/serialize.ts` | derive `html` from the tree with `writeTree` (first commit, behaviour unchanged) |
| `packages/core/src/path.ts` | (new) `parsePath` |
| `packages/core/src/repair.ts` | (new) `classifyDifference`, `repairOnce`, `settleNesting` |
| `packages/core/src/pack.ts` | run steps 4 and 5 of B9c inside `settleNesting`, passing its token check |
| `packages/core/src/report.ts` | add `nesting-repaired` to `LOSS_CODES` |
| `packages/core/src/index.ts` | re-export |
| `packages/core/test/write-tree.test.ts`, `path.test.ts`, `repair.test.ts`, `pack.test.ts` | (new, and extended) |
| `packages/harness/test/repair-browser.test.ts` | (new) the loop against Chrome |

## The exported names

Shapes are proposals.

```ts
// tree.ts
/** Writes a document from its tree. serializeFrame calls it, so string and tree cannot disagree. */
export function writeTree(doc: TreeDocument): string

// path.ts
export type PathStep = { name: string; index: number } | 'srcdoc' | 'content'   // name may be #text, #comment or #missing
export function parsePath(path: string): PathStep[]          // the grammar of B9d

// repair.ts
export type RepairClass = 'p-closed-by-block' | 'table-part' | 'element-in-itself'
export type RepairKind = 'split' | 'wrap' | 'retag'
export interface RepairStep { class: RepairClass; kind: RepairKind; names: string[]; path: string }
/** Null when the difference is outside the three classes. Looks at the node at `path`, its parent and its next sibling. */
export function classifyDifference(doc: TreeDocument, path: string): RepairClass | null
/** `attempt` counts earlier tries at this path and picks the recipe entry; each try starts from the tree before the failed one. */
export function repairOnce(doc: TreeDocument, path: string, attempt: number): { doc: TreeDocument; step: RepairStep } | null

export interface SettleOptions {
  maxSteps?: number                                          // 60, a proposal
  checkSkeleton: (html: string) => void                      // B9c step 4; throws UNSAFE_OUTPUT
}
export type Settled =
  | { ok: true; html: string; tree: TreeDocument; steps: RepairStep[] }
  | { ok: false; failure: Extract<VerifyResult, { ok: false }>; steps: RepairStep[] }
export function settleNesting(first: { html: string; tree: TreeDocument }, verify: Verifier, options: SettleOptions): Promise<Settled>
```

## How the loop works

1. **Filter first.** The serializer's drop rules (B9a) have already run, so a repair works on a tree without handlers, scripts or remote addresses. Repair adds no attribute and no element name beyond `span`, `tbody`, `tr` and a copy of the parent it splits. A copy drops `id`. A retag keeps the node's attributes, which the filter already passed for that element name. Other wrappers (`table`, `colgroup`, `td`) are an open question.
2. **Check and verify the skeleton.** `settleNesting` runs `checkSkeleton` (B9c step 4: token count, anchor), then encodes the HTML and calls the `Verifier` (B9d). An `ok` result ends the loop. Any reason other than `mismatch` (`violation`, `closed-shadow-root`, `encoding`, `depth`) ends it as a refusal.
3. **Classify the first difference.** Read `path` with `parsePath`, find that node, its parent and its next sibling in the intended tree, and ask `classifyDifference`. The parser merges text around an ignored tag, so the path may name a text node next to the real defect (`<form>x<form>y</form></form>` differs at the text); the next sibling lets the classifier see the inner `form`. A `#missing` step names the parent's child list, and the classifier looks at the parent's last child. No class means refusal with the verifier's own `mismatch` and `path`.
4. **Repair one node.** `repairOnce` applies the recipe for the class, in this order, and returns a new tree:
   - `p` closed by a block: split the `p` around the block. The copy holds the siblings that followed, without the `id`; omit it when empty.
   - Table part: wrap a `tr` that sits directly in a `table` in a `tbody`. Wrap a `td` or `th` that sits outside a `tr` in a `tr`. Both apply only when a `table` is an ancestor. A part inside the same part needs a wrapper that this list may lack; see the edge cases.
   - Element inside itself: split the parent around the inner node; if the next verify names the same path, retag the inner node to `span`.
5. **Write again and loop.** `repairOnce` also refreshes each iframe's `srcdoc` attribute in the tree from its nested document, because `matchTrees` compares that attribute (B9b). `writeTree` writes the repaired tree and the loop returns to step 2. A repair that leaves the same difference at the same path is undone, and the next recipe entry runs on the tree from before it; when none remain, refuse.
6. **Stop at the cap.** After `maxSteps` repairs, refuse with the last failure. E9 used 120 and saw at most 9 steps for recipes on the catalogue and 30 on random trees; the release limit itself was not tested.
7. **Report.** One `nesting-repaired` loss per frame, with `detail` giving each kind, the element names and counts. `status` is `partial`, as for any loss (B9c).

`pack` runs one loop over the whole skeleton. A first difference inside a frame has a path with `srcdoc` steps; the repair edits the nested `TreeDocument`, and the parent's `srcdoc` attribute is refreshed from it (step 5). The loop's last `ok` result is B9c's step 5, so the packer does not verify again. `checkSkeleton` has run on every skeleton the loop wrote, the final one included.

## Steps

- [ ] First commit, readability only: derive `html` in `serializeFrame` from the tree with `writeTree`. B9a's tests must pass unchanged, and a property test shows `writeTree(tree)` equals the old string for 2,000 seeded trees.
- [ ] Write `parsePath` and its tests against B9d's grammar.
- [ ] Write `classifyDifference` and `repairOnce` with pure tests: tree in, tree out.
- [ ] Write `settleNesting` with a scripted fake `Verifier` for the cap, the stuck difference and the refusals.
- [ ] Wire `pack`, add the loss code, re-export, run knip.
- [ ] Write the harness test with `chromeVerify` (B9d): each case runs the whole loop in Chrome and loads the final file.
- [ ] Copy E9's case names into the Implementation Record, because the spike branch may disappear.
- [ ] Change the expectations in B9e and B9f in this pull request if they are done; otherwise leave them to those todos.

## Edge cases (must be covered)

| Input | Expected |
|---|---|
| `p` holding text, a `div`, then text | Split; the `p` closes before the `div`; a new `p` holds the trailing text; no empty `p`; one `nesting-repaired` loss |
| `p` ending with a `div` | Split with no copy; the tree match passes |
| `a` inside `a` | Split the outer `a`, or retag the inner to `span` if the split leaves the same path; text and order unchanged |
| `form` inside `form`, `button` inside `button`, `h1` inside `h2`, `li` inside `li`, `dd` inside `dd`, `dt` inside `dt`, `option` inside `option`, `rt` inside `rt`, and `dd` inside `dt` or `dt` inside `dd` | Each settles; the loss names the element |
| `tr` directly in `table`; `td` directly in `tbody` | Wrapped in `tbody` or `tr`; exact match |
| A table part inside the same part (`tr` in `tr`, `td` in `td`) | Settles only if a wrapper from the list reaches an exact match; otherwise refused. The test records which of E9's nine such trees settle |
| `table` holding a `div`, text, `span`, `a` or `p` as a child | Refused: the parser moves it, and E9 did not include it |
| `nobr` inside `nobr`; `select` holding an `input` | Refused (E9 saw them, the owner's list does not name them) |
| `tr` inside a `div` with no `table` ancestor | Refused until a test shows a wrap that settles (open question) |
| `html`, `body` or `head` inside the page; a void element with children | Refused: no class fits |
| Nesting inside a declarative shadow root or a `template` | Refused |
| A defect inside a `srcdoc` frame | The nested document is repaired through its `srcdoc` path; the parent's `srcdoc` attribute is rewritten; one loss per frame |
| A chain of 600 `div` | Refused: the first difference is no class. No depth check exists; a Chrome-only match passes 511 and WebKit stops at 510 |
| A tree where each repair exposes another defect and the cap is reached | Refused with the last `mismatch` and its path; nothing written |
| A repair that leaves the same path twice with no recipe left | Refused with that `mismatch` |
| A tree with an `img onerror` inside a `p` closed by a block, built without the serializer | `violation`, refused; the parse ran no script, made no request and opened no dialog |
| A split of any parent (`p`, `a`, `form`, `li`) that carried an `id` | The copy has no `id`; every other attribute stays |
| `<form>x<form>y</form>z</form>` and the same with `a` | The first difference is text; the classifier finds the inner node by its next sibling; settles |
| A repair inside a frame | The parent's tree holds the refreshed `srcdoc` attribute, so the next verify finds no attribute mismatch |
| An `a` retagged to `span` with an `href` | The `span` keeps `href`; the verifier's scan accepts it as it did on `a` |
| Visible text of the output against the tree before repair | Same text nodes in the same order, for every repaired case |
| Repair never adds an attribute, and never adds a name outside `span`, `tbody`, `tr` and the split parent | Checked over the whole case table |
| `maxSteps: 0` | Every repairable tree is refused |

## Acceptance criteria

Every row passes on Node and Bun for the pure and scripted tests, and in Chrome for the harness rows. The sink is never written before the loop ends in `ok`. No row in the table needs the drop fallback. A refused tree reports the verifier's `mismatch` reason and path, as before.

## Tests

`node:test`. Core: at least 24 cases for `parsePath`, classification, each recipe and the loop with a fake verifier. Harness (`BROWSER_TEST`, skipped under Bun): at least 30 cases from E9's catalogue, written afresh as records. They cover the three classes and at least eight refusals. Each released file is loaded from disk in Chrome, and its tree must equal the repaired tree. The inert-parse row needs a hand-built tree and the harness sinkhole check. Firefox and WebKit are not run here.

## Verification

```sh
pnpm exec knip
make ci
```

## Docs to update

The plan, sections 5.7 and 9.2 (move B9g to done); `packages/core/README.md`; B9e and B9f expectations if those are done; the B9a nesting row (it still refuses everything the loop does not settle).

## Risks and open questions

E9 left these untested. Each stays open until a case here or a later experiment answers it.

- **A real loop needs an inert parse.** E9's loop parsed in a `srcdoc` frame with scripting on, and hostile handlers ran there. This todo parses through B9d's `parseTree`, which uses `DOMParser`. Its document runs no script and loads nothing, and the harness test must show that. A `noscript` tree reads differently with scripting off; B9a drops `noscript`.
- **Real pages.** Every E9 input is synthetic. How often real pages hold each class, and how much the repair changes them, is unknown. Random trees, 77% defective, do not model the web.
- **The step cap.** E9 never tested a release limit. 60 is twice the largest recipe count on random trees. Pages with many defects may hit it and be refused.
- **Locating the node.** The first difference sometimes names the wrong node, such as a `table` instead of the child the parser moved. A better locator might widen what repairs, but it is not tried here.
- **Retagging and CSS.** B9a drops all CSS with `style-dropped` (D24), so a retag to `span` changes no selector yet. Once row 11 keeps styles, retagging a `p` or an `a` can change which rules match; the harness cannot see that. Revisit then.
- **Meaning changes.** Text can leave a link (`p>a>div` split), controls can lose their form (`p>form` retagged), and a split adds copies of the parent. The loss `detail` names these changes. E9's form-owner check keyed forms by `id`, so it could not see a control moved into an id-less clone.
- **Which table cases.** E9 counted table content the parser moves out (13 trees) apart from table parts, and wrap fixed only the parts. This todo refuses the former, and refuses a part with no `table` ancestor. The owner's "table parts (wrap)" may be meant to cover more.
- **The class lists are ours to read.** The owner's list is "such as `a`, `form`, `button`, headings, `li`, `dd`, `dt`, `option`, `rt`". This todo treats it as closed. E9's per-class rows also include `nobr` and `select` closing, and they stay refused until the owner or a later todo adds them.
- **No drop, so `invalid-nesting-dropped` does not appear here.** E9's recommendation 3 drops void elements with children, raw-text children, and `html`, `body` or `head` inside the page. This todo refuses those instead. The code stays B9a's, for `title` and `textarea` children.
- **`td` as a wrapper.** E9 lists `tbody`, `tr` and `td`, but the only thing a `td` could wrap is table content the parser moves out, which is refused. `table` and `colgroup` wrappers are untested.
- **`name` on the split copy.** E9's copy dropped `id` and kept `name`. A duplicated `name` could matter for forms and anchors; untested.
- **Frames and shadow roots.** E9's serializer wrote neither, so no repair inside an `srcdoc` frame was run, and the per-frame loop here is new. Shadow roots stay refused.
- **Scale and time.** One parse of the skeleton per step; a million nodes was not tried. A packer that renders pages for fidelity checks needs a time limit, because Chrome hung on a 300-deep `span` and `p` chain.
- **Parser state, depth and other builds.** A form left open after `</div>` is refused because no class fits it, and so is a chain over 510 levels, with no depth check of its own. One build of each engine was used, and Playwright's WebKit is not Safari. Firefox and WebKit loaded only five of E9's repair strategies.
- **Adopt, as an alternative.** E9 found that writing what the parser read (80% text intact) is a fair alternative. The owner accepted split, wrap and retag; this todo does not build adopt or drop.
- **Corpus gaps.** Not covered: script-made `head` children, nodes after `body`, quirks mode, `selectedcontent`, NUL and CR in raw text, the rarer `p`-closing blocks (`xmp`, `listing`, `hgroup`, `search`) and `table>svg`.
- **Order against B10.** B10 does not need this todo: its first fixture holds no such nesting. Until B9g is done, a page with these classes is refused.

## Definition of done

- [ ] Claimed: first commit moved this file `ready/` -> `ongoing/`
- [ ] Follows the applicable guidelines
- [ ] Both `/code-review` rounds run per `AGENTS.md`; findings and fixes in commit messages
- [ ] `/write-readable-code` run if code changed; findings fixed or explained, listed in commit messages
- [ ] Prose drafted with `/writing` and reviewed with `/writing-review`
- [ ] `make check` and `make test` green
- [ ] Moved `ongoing/` -> `done/` in the last work commit; plan updated; Implementation Record added
