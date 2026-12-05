# The walker should read each sheet's CSSOM rules and resolve every `url()` against the sheet's own address

> Recommended by the agent, awaiting the owner. The plan's section 9.1 records the result.

**As of December 2026.** Experiment E11 asked which source gives the most faithful CSS text for a page, as the in-page walker will see it, and what a route must add to that source. Code is in `spikes/css-source/` on branch [`spike/e11-css-source`](https://github.com/permpress/packmein/tree/spike/e11-css-source/spikes/css-source) (commit `2a6863a`), which is never merged. Raw results were written to its git-ignored `out/` folder and are not committed.

## The verdict is "pass": CSSOM text with resolved addresses scored best among the sources a page can read synchronously

The pass condition was stated before the runs: one source, the `url()` resolution rule and a cost figure, each claim tied to a corpus page. Each source was scored by pixels, as a flat HTML file (the sheets of every tree replaced by one `style` element, resources left as written) against the live page in the same engine. A score of 0 means no differing pixel; 50 pages were tried per engine.

| Source | Pages with 0 differing pixels (Chrome / Firefox / WebKit) | What it gets wrong |
|---|---|---|
| `S`: served text, read as is | 32 / 33 / 33 | Relative `url()`; rules added or edited through the CSSOM; adopted sheets |
| `SB`: served text, `url()` resolved against the sheet | 41 / 43 / 43 | The same CSSOM edits and adopted sheets |
| `R`: CSSOM `cssText`, read as is | 36 / 36 / 36 | Relative `url()` (every engine keeps the address as written) |
| `RB`: CSSOM `cssText`, `url()` resolved against the sheet | **45 / 45 / 45** | Five pages in each engine, all cross-origin (see below) |
| `H`: served text while it matches the live rules, else `RB` | 47 / 49 / 49 | Three pages in Chrome; the 49s are inflated (see below) |
| `C`: computed styles written on each element | 44 / 47 / 47 | Pseudo-elements, `url()` forms, frames; 5.0 MB for 50 pages against 20 KB |

Recommendation (opinion, awaiting the owner): read `RB` in the walker's synchronous copy, as [B11d](../../todos/ready/B11d-walker-reads-stylesheets.md) already proposes, and add the rules in the section on what the route adds. `H` wins two more pages in Chrome, both cross-origin sheets whose server sends `Access-Control-Allow-Origin` but whose `link` has no `crossorigin` attribute (`xo-acao-no-attribute`, `xo-cors-import`). It needs an asynchronous refetch and about five times the time, so I do not recommend it for the page route.

The Firefox and WebKit counts for `S`, `SB` and `H` hold two pages (`xo-no-cors`, `xo-import-from-local`) that pass only because Playwright's request interception let `fetch` read a cross-origin sheet without the header. A probe showed the response carried no `Access-Control-Allow-Origin`. Only Chrome's rows are valid for refetch. The `R`, `RB` and `C` rows do not depend on `fetch`.

## The setup used the repository's Chrome driver, a sinkhole and two cached engines

Versions: macOS 27.0.1, Node 24.19.0, Google Chrome 158.0.8127.108 headless through `packages/harness/src/chrome.ts`, and Playwright 1.65.1's cached Firefox 159.0 and WebKit 27.2. Nothing was downloaded. Every engine ran behind the harness sinkhole, and every address (including `http://b.test`, the second origin) was answered from memory by request interception. Other sessions loaded the machine (the load average ranged from 5 to 200 during the runs), so timings are noisy.

```sh
cd spikes/css-source
node run.mjs chrome && node run.mjs firefox && node run.mjs webkit
node perf.mjs chrome   # also firefox, webkit
node analyse.mjs
```

The 50 pages cover inline and linked sheets, `@import` chains with `media`, `layer()` and `supports()`, `@layer`, `@supports`, `@container`, nesting, `:is()`, `:where()`, `:has()`, `@scope`, vendor prefixes, rules the engine drops, `url()` in eight forms, `image-set()`, custom properties holding `url()`, `<base href>`, adopted sheets (document and shadow root), `insertRule`, `deleteRule`, CSSOM edits, shadow roots, three kinds of frame, `media`, disabled and alternate sheets, and six cross-origin arrangements. Image files differ by path, so an address read against the wrong base paints another colour instead of nothing. Re-screenshotting each live page differed by 0 pixels in every run.

An in-page reader, written with saved getters and indexed loops (no `for...of`, no spread), reads every sheet of each root in both ways at once. Chrome's own reading came from `CSS.getStyleSheetText`, as in the harness.

## The `url()` rule: resolve against the sheet's address, because `cssText` keeps addresses as written

Every engine returns a relative `url()` unchanged from `cssText`, so `R` fails each page with a relative address (`linked-rel-url`, `base-href`, `url-forms`, `image-set`, `custom-prop-url`, `import-rel-url`, `shadow-link`, `frame-src-linked`). The rule that scores 0 on all of them in all three engines is:

- A linked or imported sheet resolves against its `href`. `import-rel-url` shows an imported sheet resolving against its own address, not the importer's.
- A `style` element and an adopted sheet resolve against the document's `baseURI`, so a `<base href>` counts (`base-href`, `adopted-document`).
- A custom property holding `url()` resolves the same way (`custom-prop-url`).
- A `data:` address stays as written.

The spike resolved addresses with a regular expression, which handles only `url()`. A string address inside `image-set()` was not tested, which is one reason the real rewriter must read tokens.

## What the route adds to the CSSOM text

| Gap | Evidence | What the route does |
|---|---|---|
| Alternate sheets report `disabled: false` but do not apply | `disabled-alternate`: all four text readers drew a box the page did not, until the reader skipped a `link` whose `rel` holds `alternate` | Skip it (and a `disabled` sheet) |
| WebKit gives an imported sheet an empty `media` | `import-media`: the `print` import applied in WebKit; the import rule's own `media` was right | Read `media` from the import rule |
| `layerName` and `supportsText` come without wrapper syntax | `import-layer`, `import-supports`: `base`, `display:grid` in all three engines | Write `@layer base {}` and `@supports (display:grid) {}` around the sheet's text |
| An import whose `supports()` fails has no sheet in Chrome | `import-supports` | Nothing to write |
| A cross-origin sheet without CORS throws `SecurityError` on `cssRules` | `xo-no-cors`, `xo-import-from-local`, `frame-cross-origin` (all engines) | The page route reports a loss; the Chrome step supplies the text |
| Rules of a cross-origin frame cannot be reached | `frame-cross-origin`: `contentDocument` is `null` | Same |

An import's condition therefore survives: `media`, `layer()` and `supports()` each read correctly once the three adjustments above are made. Imports inline before the rest of the importer's rules, which the spike did and which scored 0 for `import-chain`, `import-media`, `import-layer` and `import-supports`.

The fourth source, computed styles, recovered the two cross-origin no-CORS pages (`xo-no-cors`, `xo-import-from-local`) in Chrome. It cannot take a pseudo-element, a `url()` form (`url-forms`), or text in `content` (`selectors-strings`, `unicode`), and it writes 250 times the bytes. It is no source for the walker.

## Edge cases from the todo

| Input | Result |
|---|---|
| Cross-origin sheet without CORS | Rules throw; served text cannot be fetched in Chrome (`TypeError`). Neither candidate reads it. `xo-cors` (with `crossorigin` and the header) reads in both |
| Cross-origin sheet with the header but no `crossorigin` attribute | Rules throw; a refetch reads the text in Chrome (`xo-acao-no-attribute`) |
| Rule dropped at parse | `dropped-at-parse`: `cssText` lacks a `color:` with no value, an unknown property and a rule with `:foo()`; served text keeps them. Pixels equal in all engines. A late `@import` has no effect in the engine, and pixels are equal (`import-late-ignored`) |
| `insertRule`, `deleteRule`, CSSOM edits, adopted sheets | Read only from the CSSOM. Served text fails `insert-rule-style`, `insert-rule-linked`, `delete-rule`, `cssom-mutation`, `adopted-document`, `adopted-shadow` in all engines |
| Relative `url()` in a linked sheet | Resolved by the rule above in `RB`; kept as written by `R` |
| `@import` with condition | Survives with the adjustments above |
| Vendor prefixes | The engine rewrites aliases in `cssText`: Chrome writes `box-shadow` for `-webkit-box-shadow` and `appearance` for `-webkit-appearance`; Firefox writes `user-select` for `-webkit-user-select`; WebKit keeps `-webkit-box-shadow`. Pixels equal in the same engine |

`cssText` also rewrites values: `#e33` becomes `rgb(238, 51, 51)`, `color-mix(in srgb,red 40%,blue)` becomes `color-mix(in srgb, red 40%, blue 60%)`, `border:2px solid #000` becomes three longhands, and `@keyframes` `from`/`to` become `0%`/`100%`.

## The styles score reaches 1 only if the truth is parsed by the engine too

The harness's declaration reader (`declarationsOf` in `css.ts`) scored the strict comparison: `R` and `RB` matched 0 of 50 pages, because every `cssText` value is respelled. Passing both the debugger's text and the candidate's text through a constructed sheet in the same Chrome removes that. Then `RB` matched all declarations, with none extra, on 41 of 50 pages, against 42 for `S` and 43 for `H`.

The nine misses of `RB` have three causes. Five sheets cannot be read (`frame-cross-origin`, `xo-no-cors`, `xo-acao-no-attribute`, `xo-import-from-local`, `xo-cors-import`). Three have a debugger text that predates a CSSOM edit (`insert-rule-linked`, `delete-rule`, `cssom-mutation`), so the harness's own view is stale there. One adds two declarations from sheets that do not apply (`disabled-alternate`). Firefox and WebKit have no such reader, so their runs scored pixels alone.

## Cost: about 30 ms per 1 MiB sheet, and 1.4 times the bytes

Median of 7 runs in the page (5 for the hybrid check), with saved getters and indexed loops.

| Sheet | Served read | `RB` read | Hybrid check | Refetch |
|---|---|---|---|---|
| 1 MiB, 27,887 rules | 0 / 1 / 0 ms | 29 / 40 / 19 ms | 145 / 99 / 62 ms | 15 / 12 / 25 ms |
| 2,000 rules (134 KB) | 0 / 0 / 0 ms | 3 / 4 / 2 ms | 17 / 11 / 6 ms | 3 / 4 / 5 ms |
| One rule of 1 MiB | 0 / 1 / 0 ms | 4 / 1 / 5 ms | 24 / 6 / 10 ms | 45 / 11 / 15 ms |

Order of figures: Chrome / Firefox / WebKit. The `cssText` of the first sheet is 1,466,900 characters against 1,048,595 served. The page's JavaScript heap kept 1.47 MB for it in Chrome after a forced collection. A served read kept about 100 bytes, because the string is shared with the document; native memory was not measured. A served sheet of 1 MiB becomes about 1.4 MiB as `cssText`, so the `textLength` check of 1 MiB must apply to the text the walker reads, not to the served size.

## What was not tested

- Real pages, and whether the corpus' coverage is typical.
- Opening a file that one engine serialized in another (aliased and respelled properties).
- Declarations in Firefox and WebKit (only Chrome has a debugger reader).
- The `style` attribute, string-form `image-set()`, `@import` cycles, many sheets per page, and sheets that change between the read and a refetch.
- Hostile pages that replace the saved getters (see the clean-getters result) and a `Proxy` on a sheet.
- Native memory, and Safari.
- Firefox and WebKit cross-origin refetch: the interception made the result invalid.
- The first Chrome run exposed two corpus mistakes (two cross-origin pages shared one file path, and a default background hid imported rules); both were fixed and every engine was rerun.
