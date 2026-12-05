# Repairing nesting that HTML cannot express is safe if an exact tree match follows each repair, and worth doing for three classes

> Decided by the owner on 2026-12-04: see D21 in the [plan](../../plans/packmein-v1.md).

**As of December 2026.** Experiment E9 asked whether the packer can repair a node that HTML cannot express, report a loss, and verify again (decision D16 in the plan), or whether it should refuse such pages. Code is in `spikes/nesting-repair/` on branch [`spike/e9-nesting-repair`](https://github.com/permpress/packmein/tree/spike/e9-nesting-repair/spikes/nesting-repair) (commit `c598294`), which is never merged. Raw results were written to its git-ignored `out/` folder and are not committed.

## The verdict is "partly": repair is safe, but only three classes keep the page

The pass condition was stated before the runs: a repair counts as safe if the repaired tree re-parses to exactly itself in Chrome, Firefox and WebKit, and no repair changes which node scripts, handlers or remote references end up in. It counts as worth doing for a class if most pages of that class keep their visible text, in order.

| Part | Result | Evidence |
|---|---|---|
| Repair reaches an exact tree match | Pass, with a parser in the loop | 177 of 177 catalogued trees that change, with each of four recipes; 1,159 of 1,159 random trees |
| Repaired files read the same in all engines | See "Repaired files" | One Chrome file load against Firefox, WebKit and the loop's own parse |
| A repair opens no hole | Pass in the tests run | 0 of 418 filtered, repaired runs reloaded anything active; unverified controls did |
| Visible text and order survive | Class by class | Three classes at or near 100%; the rest lose text, or are content the serializer already drops |

Recommendation (opinion, awaiting the owner): repair three classes, keep refusing the rest, and make the exact tree match the only gate. The sections below give the evidence and the loss codes.

## The setup used the repository's Chrome driver, a sinkhole and two cached engines

Versions: macOS 27.0.1 on an Apple M1 Pro, Node 24.19.0, Google Chrome 158.0.8127.108 headless through `packages/harness/src/chrome.ts`, and Playwright 1.65.1's cached Firefox 159.0 and WebKit 27.2. Nothing was installed or downloaded beyond the repository's pinned dependencies. Chrome ran behind the harness sinkhole; Firefox and WebKit ran behind the same sinkhole with every request outside `file:`, `data:` and `about:` aborted.

```sh
cd spikes/nesting-repair
node run-catalogue.mjs && node run-repair.mjs      # minutes
node run-fidelity.mjs 0 4  # shards 0 to 3, about 25 minutes
node run-fuzz.mjs 1500 && node run-holes.mjs && node run-semantics.mjs && node run-adopt.mjs && node run-cross.mjs
```

The tree is read the same way everywhere: element names with namespaces, attributes in order, text merged, comments, the contents of `template`, and the form each control belongs to. Text and boxes are scored with the harness's own `visibleText`, `compare`, `compareBoxes` and `comparePixels`, against the live page: the DOM as the page holds it, built in Chrome by script or by the parser.

The serializer is the one B9a describes, reduced to what matters here: escaping, void elements, raw text, and the extra newline after `pre`, `textarea` and `listing`. It is written in the spike, not taken from `main`, which holds no serializer yet.

## Only 239 of 416 catalogued trees survive a round trip

The catalogue holds 416 trees: 337 built with DOM calls, as a script would, and 79 read from source strings by the parser. Each was serialized and loaded from disk in Chrome, Firefox and WebKit, with scripting on.

| Kind of tree | Trees | Change on re-parse |
|---|---|---|
| Controls (plain, full table, form, inline nesting) | 4 | 0 |
| A `p` with a block inside, or closed by one | 37 | 27 |
| Table content and table parts | 48 | 34 |
| The same element inside itself, list and select content, special elements, void and raw text elements | 102 | 47 |
| Names and attributes HTML spells differently | 47 | 12 |
| SVG and MathML | 62 | 23 |
| Template, `noscript`, text, comments, source oddities, depth | 116 | 34 |
| All | 416 | 177 |

Several expected failures do not happen. A `li` or a `dd` outside a list, an `option` outside a `select`, a `legend` outside a `fieldset` and a `table` holding a hidden `input` all survive, because the parser accepts them. A `h1` that holds a `div` that holds an `h2` also survives. The E9 todo's list of cases is therefore longer than the real set for some elements and shorter for others.

- **`p` and blocks.** `p` followed by `div` re-parses to `p`, `div`, the trailing text and an empty `p`.
- **Tables.** A `table` with a `div`, text, a `span`, an `a` or a `p` for a child fails: the parser moves the child before the table. A `tr` without `tbody` gains one.
- **Nested elements.** `a` in `a`, `form` in `form`, `button` in `button`, `h1` in `h2`, `li` in `li`, `option` in `option`, `nobr` in `nobr` and `select` holding an `input` all fail.
- **Names the parser reads differently.** `DIV` and `Span` created with `createElementNS`, `image`, `svg` and `math` in the HTML namespace, `foreignobject` and `viewbox` in SVG.
- **Content that cannot be written.** A void element with children, children of `textarea`, `title`, `iframe`, `noscript`, `xmp` or `plaintext`, an end tag inside raw text, children of a `template` element itself, and a comment holding `-->`.
- **State only the parser holds.** The form a control belongs to after a `</div>` closes a `form`, and a declarative shadow root; a serializer that writes neither loses them.
- **Depth.** Chrome and Firefox stop nesting at 511 elements below `body`, WebKit at 510. A chain of 600 `div` built by script re-parses flattened everywhere; a source string that deep fails only in WebKit, by the one-element difference.

| Question | Result |
|---|---|
| Does a file load equal a parse inside a page (`srcdoc` iframe)? | Yes for all 416; the loop used the page parse, and files confirmed it |
| Does `DOMParser`, which has scripting off, equal a file load? | No for 8 trees: six with `noscript`, two with a lone surrogate |
| Does a Chrome file load with scripting off equal one with it on? | The number of trees that survive is the same (239), but three `noscript` trees flip each way |
| Do the three engines agree? | Chrome 239, Firefox 237, WebKit 236 survive; they differ on 3 trees |
| Does the newline fix after `pre` matter? | Yes: 7 more trees fail without it |

The three disagreements: Chrome reads `<?target data>` as a processing instruction and the others as a comment (two trees), and WebKit nests one element less than the others (one tree). In 1,500 random trees (below) the three engines gave the same verdict on every tree.

## Every repair converges on some trees, and a recipe converges on all, but only some keep the page

Each tree that changes was repaired by a loop: serialize, parse in Chrome, find the first difference, change the node there, repeat, stop at an exact match or after 120 steps. Locating the node by the first difference is crude, and some repairs below suffer for it. The candidates:

- **drop:** remove the node.
- **hoist:** move the node out, after its parent.
- **split:** close the parent around the node and open a copy of the parent after it, without its `id`. The copy keeps `name`, which the spike did not strip.
- **retag the node or its parent** to `div` or `span`, keeping attributes and children.
- **wrap:** put the node in the element the parser expects (`tbody`, `tr`, `td`, `ul`, `dl`, `ruby`, `fieldset`, `figure`).
- **A recipe:** try several in order, move on when one leaves the same difference, and after 8 steps use only the last.

| Repair | Converged of 177 | Visible text and order intact | Pixel-identical | Mean losses |
|---|---|---|---|---|
| Browser's own parse of the unrepaired file (reference) | 177 | 80% | 51% | n/a |
| drop | 177 | 45% | 39% | 1.0 |
| hoist | 109 | 58% | 28% | 3.5 |
| split | 112 | 74% | 29% | 3.4 |
| retag the node to `div` | 78 | 96% | 38% | 1.6 |
| retag the node to `span` | 113 | 96% | 35% | 1.8 |
| retag the parent to `div` | 97 | 71% | 20% | 1.9 |
| wrap | 29 | 100% | 55% | 1.1 |
| wrap, split, retag to `span`, drop | 177 | 74% | 38% | 1.4 |
| wrap, retag to `span`, drop | 177 | 83% | 54% | 1.9 |

Percentages are of the trees where the repair converged, so a repair that fits few trees can look good. "Text intact" means the harness's `kept`, `order` and `noExtra` scores all equal 1. "Pixel-identical" means the 800 by 600 screenshot has no pixel outside a tolerance of 8 per channel. The harness's box score is keyed on element names, so any retag counts as a lost box; it is left out of the table and the scores are in the spike's `out/`.

The browser's own repair (reading the unrepaired file) is a strong baseline. Writing the tree the parser read, then looking again until it reads back as itself, converged for 173 of 177 trees in one pass, one in two, and not for 3 (all `plaintext` cases) after 12; for the 1,500 random trees every case settled within two. That is a seventh candidate, "adopt", with the same fidelity as the reference row, by construction (its output was not scored separately). Its weakness is below: it adopts hostile structure too unless a filter runs on each tree it reads.

### Per class, a different repair wins

| Class (trees that change) | Best repair | Text intact | Pixel-identical | Reading |
|---|---|---|---|---|
| `p` closed by a block (27) | split | 27 of 27 | 8 | Same shape the parser makes, without its empty `p`; layout moves by margins |
| Table part missing or misplaced (12) | wrap | 12 of 12 | 7 | The parser's own `tbody`, `tr` and `td` |
| Table part inside the same part (9) | wrap or adopt | 8 of 8; 9 of 9 | 5; 2 | |
| Table content the parser moves out (13) | adopt, or retag to `span` | 12 of 13 | 1 (adopt; retag to `span` 0) | The first difference lands on the `table`, not the child; the `table+` recipe, which wraps the child in a cell, was tried and gained nothing (13 converged, 12 text intact, 1 pixel-identical) |
| `a`, `form`, `button`, headings, `nobr` in themselves (12) | adopt, retag to `span` | 12 of 12 | 7; 6 | A nested link or form becomes a sibling or a `span` |
| `li`, `dd`, `dt`, `option`, `rt`, `select` closing (15) | adopt, split | 15 of 15 | 3 | |
| `html`, `body`, `head`, `frameset` inside `body` (5) | adopt | 4 of 5 | 2 | Attributes merge into the real root; dropping is safer |
| Void element with children (6) | drop | 5 of 6 | 5 | The children never show |
| Raw text or text-only element with children, end tags in raw text (22) | drop | 16 of 22 | 16 | Content the serializer already drops |
| SVG or MathML that leaves foreign content, or is renamed (23) | wrap, retag, drop recipe | 23 of 23 | 23 | The serializer drops foreign content anyway |
| `template` children, parser state, depth (11) | adopt | 10 of 11 | 10 | Adopt converges on all 11 |
| Names, attributes, text characters (22) | serializer rules | n/a | n/a | Not nesting: lowercase, drop, replace |

The "text intact" count for raw text and foreign classes is of visible text, which these elements often do not show; read it as "dropping costs nothing visible", not as repair.

The recipe `wrap`, `split`, `retag to span`, `drop` needed the drop fallback in 25 of 177 trees and finished in at most 9 steps; with no split in it, 77 needed it. On random trees, which hold far more faults than real pages, 79% to 82% needed drop, with a median of 10 losses. Drop always converges, and it removes text in 135 of 177 trees (visible text in 97) when used alone.

## No repair opened a hole in the tests, and a skipped check did

Hostile payloads (`onerror`, `onclick`, `javascript:` and `.invalid` addresses, `noscript`, `xmp`, `iframe`, `style`, `plaintext` and `textarea` text, the known `mglyph`, `svg` and `form` mutation strings) were placed at 38 nesting defects. Each was run with 11 of the 12 repairs (not the `table+` recipe), in four orders, in Chrome. Each final file was then loaded with no policy in Chrome, Firefox and WebKit, with synthetic events sent to every element. "Filter" is the serializer's drop rules reduced to elements, attributes and addresses.

| Order | Runs | Converged | Reloaded tree held active content the intended tree did not |
|---|---|---|---|
| Filter, repair, verify | 418 | 395 | 0 |
| Repair, filter, verify | 418 | 329 before the filter, 393 equal after | 0 |
| No filter, repair, verify (control) | 418 | 329 | 25 runs, all stuck at step 0 with no repair applied |
| One repair step, no second look (control) | 340 | 0 | 29 runs |

- Every run that converged had a reloaded tree equal to its intended tree: 0 exceptions.
- The 70 distinct files from the first order made no request, ran no script and opened no dialog in any of the three engines.
- The 23 runs that did not converge were refused by the match, which is the intended outcome.
- The controls show the check can see a hole. Where `noscript` or `xmp` text holds `</noscript><img onerror=...>`, an unfiltered, unverified run released an `img` that the intended tree lacks. These controls also skipped the filter, and most of the 29 involved no repair at all (the serializer wrote raw text holding its own end tag, or a name such as `image` that the parser reads as `img`), so they show that unverified, unfiltered output can hold active content, not that repair causes it.
- Repair adds no element name outside `div`, `span`, `table`, `colgroup`, `tbody`, `tr`, `td`, `ul`, `dl`, `ruby`, `fieldset` and `figure`, and adds no attribute. A split copy drops `id` and keeps every other attribute, `name` included, so no id was duplicated.

Repairs change what the page means in these ways, found with a separate check of 177 repaired trees:

| Change | Repairs affected |
|---|---|
| Text moved out of a link | `a` in `a` when the inner link is retagged or its parent retagged; `p>a>div` under split, hoist and the recipes (so split on a `p` can change link membership); 1 to 5 trees per repair |
| Controls lose their form | `p>form` retagged to `span` (and the wrap and retag recipe); `form` in `form` when the parent is retagged; 1 tree each |
| Text order changed | hoist 18 of 109 trees; retag the parent 2 |
| Text lost | drop 135 of 177 (97 by visible-text score); recipe 17 to 56; split 1 (`template>both`) |
| New elements | split 17 (copies of the parent, with its attributes minus `id`), wrap 29 (no attributes) |

None of these is an escape: handlers and `action` are dropped before repair, so a moved node cannot gain a handler or a destination. The loop's cost is one parse of the whole skeleton per step. Recipes took a median of 1 step and at most 9 on the catalogue (30 on random trees); single repairs took up to 89 (split or hoist on a chain of 600 `div` or `b`).

## Repaired files read the same in all three engines, except beyond 510 levels

The 608 converged repairs of the catalogue by five repairs (split, wrap, retag to `span`, and two recipes) were loaded from disk in each engine and compared with Chrome's file load and the loop's own parse. 602 read identically in all four. The other 6 are two trees of 600 nested elements, where WebKit nests one element less (510 against 511), so a repaired file that deep reads differently there. The other repairs (hoist, drop, retag to `div`, retag the parent, and the recipe with a table rule) were not loaded in Firefox and WebKit.

## Recommendation (opinion): repair three classes, keep refusing the rest

1. **Repair these classes, with an ordered recipe.** The three classes are the per-class rows for a `p` closed by a block; table part missing or misplaced, or inside the same part (wrap converged on 8 of 9 of the latter); and the same element inside itself, with `li`, `dd`, `dt`, `option`, `rt` and `select` closing. A `p` closed by a block: split the `p`. A table part missing or misplaced: wrap in the missing `tbody`, `tr` or `td`. The same element inside itself, and `li`, `dd`, `dt`, `option`, `rt`: split the parent around the inner node, or turn the inner node into a `span`, and say so.
2. **Make the exact tree match the only gate.** After every repair, serialize and parse again, and compare with the repaired tree. Release only on an exact match. In the tests the recipes used only the last repair (drop) after 8 steps, and the loop gave up at 120; a release limit is not tested and must be set. A tree that does not converge is refused as today.
3. **Drop, report and keep going only for content the rules already drop.** Void elements with children, raw text children, `html`, `body` and `head` inside the page, and foreign content. Elsewhere, refuse instead of dropping text: drop removed text in 135 of 177 trees and changed visible text in 97.
4. **Run the filter first, then repair, then verify.** Order matters for the loss report; the match decides safety.
5. **Refuse the rest** until a case exists: parser state (a form that stays open after a `</div>`), declarative shadow roots, depth beyond 510 (WebKit's limit; a Chrome-only match passes 511), and any capture where the recipe would drop more than a set share of the visible text. The share is untested.
6. **Do not repair names, attributes or characters.** Those are serializer rules: lowercase or drop an element name, drop an attribute the parser reads differently, replace NUL and lone surrogates, write no comment or processing instruction.

Loss codes to report, one per frame as B9a already defines: `nesting-repaired` for a repair that keeps content (the detail lists the kind and the element names: split, wrapped, moved, retagged, with counts), and `invalid-nesting-dropped` (already in B9a's list) for a node removed. A capture that the loop cannot settle fails with the verifier's existing `mismatch` reason and the path of the first difference.

### B9a stays as drafted, and B9b, B9d, B9e, B9f and the plan carry the result

| File | Under refusal (as drafted) | Under the recommendation |
|---|---|---|
| B9a | Writes nesting as recorded; the verifier rejects | Keep for the first pull request: B9a has no parser, so it cannot run the loop. Add that a later todo adds repair on top |
| B9b | Not affected | Each `srcdoc` frame is its own document and needs its own loop. Repair inside declarative shadow roots was not tested and stays refused |
| B9d | The verifier returns a path and a reason | It must also return the nodes at the first difference, and a cost: one parse per repair step |
| B9e and B9f | Ten nesting cases and generated trees are `rejected` | The classes above become `released` with a loss and an exact match; the rest stay `rejected` |
| Plan, D16 | Accepted as "repair with a reported loss" | Add the E9 result as our reading; do not change the owner's words |
| Plan, 5.7 | "Repair is untested" | Repair is tested, and recommended for three classes, with the limits below |

A new todo for the repair loop, after the verifier, is the natural home: it needs the parser that only B9d brings.

## Real pages, static rules, other builds and the owner's browsers were not tested

- **Real pages.** Every input is synthetic or hand-built. How often real pages hold each class, and how much text they lose, is unknown. The random trees (77% defective) are not a model of the web.
- **No parser in the loop.** Every repair here used the browser's parser to find the node. A repair from rules alone, for a packer with no browser, was tried only for tables, and only with the loop behind it. The narrow form of E7 forbids such nesting by grammar.
- **Locating the node.** The first difference sometimes names the wrong node (a `table` instead of the child the parser moved). A better locator might raise fidelity for foster-parented content.
- **CSS.** Pages here have no author styles. Retagging a `p` to a `div`, or a `table` to a `span`, changes which selectors match; the harness cannot see that without styles.
- **Layout detail.** Pixel and box scores use an 800 by 600 viewport and tiny pages, so a page with much empty space scores high. The box score treats a retag as a lost box.
- **Part of the safety result holds by construction.** "Converged" and "reloaded tree equals intended tree" are the same comparison, and with the filter first the intended tree holds no active content. The independent evidence is the 70 files loaded in three engines, which checked requests, scripts and dialogs but not trees.
- **The loop's own parse ran hostile script.** The per-step parse used an unsandboxed `srcdoc` frame with scripting on; handlers ran there in the unfiltered orders (232 runs opened dialogs). A real loop must parse in an inert document.
- **Not every strategy got every test.** Hole and semantics runs covered 11 of the 12 strategies (not the `table+` recipe), and Firefox and WebKit loaded 5. The "each repair in three engines" criterion is therefore met for those 5 only.
- **Adopt was set aside without a test against the others.** "Filter, adopt, exact match" converged on 38 of 38 hostile cases with no active content and matches the browser's own fidelity (80% text intact), so it is a fair alternative to split and wrap; its cost is that it follows whatever the parser does, which the owner may not want to accept.
- **`html`, `body` and `head` inside the page** are dropped with their children in the tests (3 of 5 kept their text); unwrapping them or refusing may suit better.
- **Semantics checks have a blind spot.** The form-owner check keys forms by `id`, so a control moved into an id-less cloned form goes unseen.
- **Corpus gaps.** Not covered: script-made `head` children, nodes after `body`, quirks mode, null or foreign namespaces on HTML names, `shadowrootmode` set by script, `selectedcontent`, relaxed attribute names, NUL and CR in raw text, the rarer `p`-closing blocks (`xmp`, `listing`, `hgroup`, `search`), and `table>svg`.
- **Hole analysis scope.** The filter is a reduced copy of B9a's rules. Attacks were synthetic, one Chrome build was the loop, and only Chrome, Firefox and WebKit were loaded. No real clicks, name lookups or scroll events.
- **Shadow roots and frames.** The spike's serializer writes neither, so no repair inside a shadow root or an `srcdoc` frame was run.
- **Scale.** No page above a few hundred nodes was repaired; the cost of one parse per step on a million nodes is unmeasured.
- **Scripting off.** Six `noscript` trees read differently with scripting off. The saved file's reader may have it off; B9a drops `noscript`.
- **Other builds.** One build each of the three engines; Playwright's WebKit is not Safari.
- **A hang found on the way.** Chrome did not finish laying out a `span` and `p` chain 300 deep built by script (and was fine at 250). The cases were cut to 25. It is a property of that page, not of repair; a packer that renders pages for fidelity checks needs a time limit.
