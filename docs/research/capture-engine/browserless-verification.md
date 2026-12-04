# A narrow output form checked without a browser passes its tests, but only for pages that fit the form

As of December 2026. Experiment E7, run on 2026-12-04. Code is in `spikes/browserless-verification/` on branch [`spike/e7-browserless-verification`](https://github.com/permpress/packmein/tree/spike/e7-browserless-verification/spikes/browserless-verification) (commit `77a0e98`), which is never merged. Raw results were written to its git-ignored `out/` folder and are not committed.

## The verdict is "pass" against the stated condition, with a narrow reach

The pass condition had three parts: the checker accepts the writer's output for every correct case, nothing it accepts runs code or makes a request once the file's policy is removed, and memory is recorded. All three held in the tests below. Passing generated and hand-built tests is not a proof, and nothing here shows that no other bypass exists.

| Part | Result | Evidence |
|---|---|---|
| Checker accepts the writer's output | Pass | 39 of 39 correct cases; 20,000 of 20,000 generated pages, after two fixes (see "The tests and a review found three bugs") |
| Nothing accepted runs code or requests anything, policy removed | Pass in the builds tried | 39 correct cases in Chrome 158, Firefox 159 and WebKit 27.2, and accepted generated files (3,000 in Chrome and 1,000 each in Firefox and WebKit before the fixes; 900 and 300 each after): no request, connection, script or dialog, and the loaded tree equalled the checker's tree every time |
| Attacks are rejected | Pass | 160 of 161 hand-built attacks rejected; the one accepted is plain text (see "Attacks") |
| Memory recorded for the page sizes of the large-page experiment | Pass | Whole pipeline at most 183 MiB peak on Node at 1 million nodes; 88 MiB at 200 MiB of output |
| Fidelity on real pages | Not tested | The form drops SVG, forms, frames, `select`, `noscript`, inline styles, definition lists, `figure`, relative and `mailto:` links, unquoted or capitalised font names and most CSS |

Opinion: the result supports shipping a browserless path only for output written in this form, and only with the losses reported. It does not show that the form keeps enough of real pages to be useful.

## The form is a grammar the checker reads exactly

The writer projects a page model onto the form and drops or rewrites what does not fit. The checker parses the bytes with its own code, and accepts a file only if it reads as the grammar says. There is no repair, no "ignore the unknown", and no second parser: the same bytes are given to browsers only for the test.

```
file     = "<!DOCTYPE html><html><head><meta charset=\"utf-8\">" csp [title] [style] "</head><body>" flow* "</body></html>"
csp      = <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'">
text     = tab | LF | U+0020..U+007E except < > & | U+00A0..U+D7FF | U+E000..U+10FFFD minus noncharacters | &amp; &lt; &gt; &quot; &#13;
element  = "<" name { " " attr } ">" content "</" name ">"      (void: br hr img, no end tag)
attr     = name="value"   lowercase, in one fixed order per element, double quotes, same character set as text minus tab, LF and quote
```

Everything else is outside the form. The elements are `div p span a em strong b i u s code small sub sup mark abbr cite br img hr h1`-`h6 pre ul ol li table thead tbody tfoot tr td th blockquote section article nav header footer main aside`. The attributes are `id class lang dir title`, plus `href` on `a`, `src alt width height` on `img`, `colspan rowspan` on cells and `start` on `ol`.

- **Content models are strict.** A `p` holds only phrasing content and a list holds only `li`. A table holds only `thead`, `tbody` and `tfoot`, with rows inside those. No `a` nests in an `a`, and nesting stops at 199 elements inside `body`. The HTML parser therefore never repairs anything.
- **Placeholders replace every byte of binary data.** An image is `src="data:image/png;base64,PM-<nonce>-<n>"` and a CSS image or font is the same inside `url()`. The nonce is 128 random bits per capture. The checker requires every placeholder to be the next one in file order, of the type the manifest lists, in an `img` source, a `background-image` or an `@font-face`, and to occur nowhere else.
- **CSS is a small grammar.** It allows listed properties, selectors of types, classes, ids and five pseudo-classes, and values of numbers, colours, words and font names. It has no `@import`, `url()` except at placeholders, `var()`, `attr()`, `content`, `cursor`, escapes or comments.
- **The insertion check is separate.** After the checker accepts the skeleton, the packer writes each resource as base64 at its placeholder. A second step re-derives the expected bytes and compares them with the file; any other difference rejects it. A resource must also match its declared size and the first bytes of its type, which is a sanity check, not a safety measure.

The writer and checker share one table module, so an error in its tables would pass both. It holds the elements, the attributes with their value rules, the content models, the CSS property and selector lists, and the fixed start. The parsing code is separate: the checker has its own, and the character and CSS value rules of the writer are its own too.

## The setup used three real engines and the repository's Chrome driver

Versions: macOS 27.0.1 on an Apple M1 Pro, Node 24.19.0, Bun 1.4.4, Google Chrome 158.0.8127.108 headless, Playwright 1.65.2's builds of Firefox 159.0 and WebKit 27.2 from the local cache. Nothing was installed or downloaded. The only dependency is `playwright-core`, Apache-2.0.

Chrome ran through the harness driver and sinkhole (`packages/harness/src`): a temporary profile, every connection sent to a local proxy that refuses all but named local ones. Firefox and WebKit ran through Playwright with scripting on, behind the same proxy, and with every request outside `file:`, `data:` and `about:` aborted after it was reported.

Each file was loaded from disk with its policy meta element removed. A probe then read the whole parsed tree and sent synthetic events (`mouseover`, `focus`, `error`, `load`, `click` except on external links) to every element. The run counted requests, connections at the proxy, scripts Chrome compiled with an address, console output from scripts, dialogs, and any difference between the loaded tree and the checker's tree. Namespaces, shadow roots and document mode were recorded for the 39 correct cases only.

```sh
cd spikes/browserless-verification && npm install   # playwright-core 1.65.2, pinned; no lockfile
node run-accept.mjs && node run-attacks.mjs && node run-insertion.mjs
node run-fuzz.mjs      # about 40 minutes
node run-memory.mjs    # about 3 minutes
```

## Correct cases were accepted and loaded identically in every engine

Thirty-nine writer inputs covered text, headings, links, lists, tables, `pre` with leading newlines and images of four types. They also covered a stylesheet with decimal numbers, a font, a CSS background, depth 150 and special characters. Two more cases held only content outside the form, one of it hostile CSS. Twenty-three hostile strings were used as text, as the title and as the values of `id`, `class`, `lang`, `title`, `href` and `alt`. Hostile strings are page content, such as `</style><img onerror>`, `javascript:`, a lone surrogate, NUL and an ISO-2022-JP escape. The writer turns them into inert text or drops the attribute.

- All 39 were accepted, and the checker's tree equalled the writer's.
- After insertion, the insertion check passed for all 39.
- With the policy removed, Chrome, Firefox and WebKit built the same tree as the checker for all 39, in standards mode, with no stray namespaces and no open shadow roots.
- No request, connection, script or dialog appeared. Firefox printed three decoder messages in two cases, because one test JPEG is corrupt and the font is a stub; they are not page code. The stylesheet case also lost its `font-family` declaration, since the form allows only lowercase words and quoted names.

The first run showed 13 of 39 trees equal. The checker's tree held placeholders where the file held base64, so the comparison was wrong, not the checker.

## Attacks: 160 of 161 rejected, and the accepted one is text

The 161 inputs were built by hand from the earlier results and the edge cases of the todo. Each was also loaded with the policy removed as a positive control: a rejected input that does nothing proves little.

| Group | Inputs | Rejected | Active when loaded (some engine) |
|---|---|---|---|
| Both bypasses and the planted cases of the large-page experiment | 9 | 9 | 4 |
| Planted cases and table of the hostile round-trip experiment | 18 | 18 | 14 |
| Review inputs of that experiment, rebuilt | 4 | 4 | 1 |
| Character sets, byte order marks, NUL, surrogates, controls, references, `srcdoc`, SVG, MathML, `select`, `template`, style text, links, comments, tag case | 87 | 86 | 14 |
| Invalid nesting, depth 300 and 600 | 19 | 19 | 2 |
| Placeholders lost, repeated, moved, swapped, retyped or extended | 18 | 18 | 0 |
| `data:` addresses holding SVG, HTML or markup | 6 | 6 | 0 |

In all, 35 inputs were active in Chrome, 31 in Firefox and 30 in WebKit. The other 126 do nothing alone, such as a charset change or a stray tag; their rejection shows the checker's strictness only. Both large-page bypasses (base64 elision hiding a handler) are rejected: the checker never searches for base64 in the file, so there is nothing to hide behind. The exact bytes of the four review inputs were not kept, so these are reconstructions from that experiment's table, and three of them (both ISO-2022-JP ones and the SVG style in `select` in `srcdoc`) were inert here. The first large-page bypass was also inert in every engine, so its rejection shows strictness only.

The accepted input holds U+FEFF in the middle of text. That character is legal and harmless there. A leading one is a byte order mark and is rejected, as are other character sets (including UTF-16 and UTF-7), NUL, an encoded lone surrogate, overlong UTF-8, C1 controls, DEL and noncharacters. Markup inside `srcdoc`, SVG, MathML, `select`, `template` and `textarea` is banned, and so is markup in style text; style text is checked by the CSS grammar.

## Generated pages and mutations found no file that browsers read differently

| Test | Inputs | Accepted | Result |
|---|---|---|---|
| Random page models, hostile vocabulary, through the writer | 20,000 | 19,998 (all 20,000 after the fix) | Checker's tree equalled the writer's tree for every accepted page; 18,353 pages had some content dropped |
| Mutations of valid files (1 to 3 byte-level edits; half kept the fixed start) | 300,000 | 14,871 (12,685 distinct and changed) | Rejected mostly for the fixed start, the end of `head`, bad UTF-8, a broken end tag or a character outside the form |
| Markup soup placed in the body, `style`, `title` and an attribute | 200,000 | 3,613 | Accepted ones are plain text in those places |

From these, 3,000 files went to Chrome, and 1,000 of those to each of Firefox and WebKit: half from the writer, a third from accepted mutants and a sixth from accepted soup. In all 5,000 loads the loaded tree equalled the checker's tree, with no request, connection, script or dialog. This compares each engine's parser with the checker's reading, so any loaded file the engines read differently would have failed.

The writer's pages included placeholders in only 542 of 20,000 pages, so insertion with many resources got little random coverage. The generated pages are small (350 bytes on average) and the mutations are shallow; deep or large structures came only from the hand-built cases.

## The tests and a review found three bugs

- **The checker caught a writer bug.** For 2 of 20,000 pages, the writer added an empty `alt` at the end of an image's attributes, after `width`. The checker rejected the file because the form fixes attribute order. The writer was changed to place `alt` in order, and 20,000 pages then all passed.
- **Review found a checker bug the tests missed.** The checker rejected any CSS number with a whole and a fractional part, such as `line-height:1.5`, which the writer emits. No generated value had a decimal. The pattern's alternatives were swapped, decimals were added to the generated values and to the stylesheet case, and the runs were repeated.
- **The insertion step caught a search bug.** `PM-<nonce>-1` is a prefix of `PM-<nonce>-10`, so a plain search for each placeholder failed on pages with more than ten. The step threw rather than writing a wrong file. Placeholders are now read to the end of their digits.

The large mutation and browser run used the writer and checker before both fixes. After them, a smaller rerun repeated every generated-input stage: 20,000 pages (all accepted, none rejected), 100,000 mutants (4,948 accepted), 50,000 soup inputs (893 accepted), and the correct and attack cases. It loaded 900 files in Chrome and 300 each in Firefox and WebKit, with trees equal and nothing active. The insertion and memory runs were not repeated; the second fix changed only the checker's CSS number pattern. The 2 pages the writer bug affected were never loaded in a browser.

## Insertion rejects every change tried, and disguised markup stayed inert as an image

- Of 3,000 random edits to a final file (half placed at or after the first base64 run), 72 changed nothing and the insertion check rejected all 2,928 others.
- The step also refused a text file labelled PNG and a file whose size differed from the manifest, before writing.
- An SVG with a script and a `fetch`, beginning with the PNG signature, passed the first-bytes check. Loaded as an `img` and as a CSS background, with the policy removed, it made no request and ran no code in any engine. An HTML file labelled PNG, with the signature check disabled, did the same. Neither bait file was loaded as a document, so nothing shows its script would run elsewhere.

That matches what browsers do with images, but it was tested only for `img` and `background-image`. Chrome, Firefox and WebKit decode raster images by signature and do not run script in them. A reader that opened a placeholder's bytes any other way would need its own check.

## Memory stayed small, because the checked skeleton holds no resource bytes

Peak memory is the maximum resident set size from `/usr/bin/time -l`, in MiB, for one fresh process per step. The machine was lightly loaded (load average 3 to 4). Sizes are MiB of output; the pages follow the large-page experiment: a single image or many 100 KiB images, with about 10,000 nodes, and pages of only nodes. Idle was 43 for Node and 9 for Bun. Slow cases ran once and small cases are medians of three.

| Page | Pack skeleton | Check | Insert | Insertion check | All steps, Node | All steps, Bun | Time, all steps |
|---|---|---|---|---|---|---|---|
| Single 10 | 49 | 60 | 52 | 53 | 73 | 55 | 0.08 s |
| Many 10 | 49 | 62 | 59 | 59 | 79 | 54 | 0.1 s |
| Single 50 | 49 | 60 | 55 | 58 | 80 | 66 | 0.2 s |
| Many 50 | 49 | 62 | 65 | 70 | 91 | 70 | 0.4 s |
| Single 200 | 49 | 60 | 58 | 69 | 80 | 75 | 0.6 s |
| Many 200 | 50 | 62 | 81 | 88 | 88 | 84 | 1.1 s |
| 10,000 nodes | 49 | 60 | 47 | 48 | 61 | 30 | 0.05 s |
| 100,000 nodes | 54 | 65 | 50 | 55 | 69 | 53 | 0.08 s |
| 250,000 nodes | 62 | 76 | 54 | 66 | 88 | 85 | 0.14 s |
| 500,000 nodes | 69 | 95 | 60 | 85 | 119 | 148 | 0.24 s |
| 1,000,000 nodes | 80 | 133 | 73 | 119 | 183 | 249 | 0.4 s |
| 10 MiB text node | 58 | 67 | 57 | 77 | 88 | 53 | 0.07 s |
| 10 MiB stylesheet | 58 | 76 | 57 | 77 | 96 | 116 | 0.3 s |

Text nodes and stylesheets of 1 and 4 MiB used less (51 to 72 for all steps on Node). "Pack skeleton" streams the skeleton to a file; a test confirmed its bytes equal the writer's. Resources were spooled to files beforehand and read in 192 KiB chunks.

The checker reads the whole skeleton as one string, so its memory grows with node count (133 at a million nodes), not with resource bytes. For comparison, the large-page experiment's `parse5` tree needed 663 at a million nodes and 1,023 at a 200 MiB single asset. Its streaming SAX check needed less at a million nodes (107), and its elided tree needed 118 at a 200 MiB single image, against 60 for the check here (80 for all steps); those two were found unsafe.

The lowest V8 heap cap tried, 16 MiB (`--max-old-space-size`), was enough for the whole pipeline on pages with images and for the check alone on the others. As in the earlier experiment, the cap leaves out buffers and some strings, so use the resident figures.

## Real pages, deployed Workers and proof are all outside what was tested

- **Workers.** Nothing ran in workerd or on a deployed Worker, so the 128 MB limit, CPU time and request limits are untested. The Node figures include about 43 MiB of runtime.
- **Real pages.** Every input was synthetic or hand-built. How much of a real page the form drops, and whether the dropped parts matter to readers, was not measured. The form removes forms, SVG, MathML, `select`, `noscript`, frames, inline styles, comments and most CSS.
- **Engines.** One build each of Chrome, Firefox and WebKit. Playwright's WebKit is not Safari. The installed release Firefox (161) and older builds were not used. Headed browsers were not.
- **Observation.** The judgement of "active" has holes. Requests for `file:` addresses were not counted in Firefox and WebKit, and a handler that throws left no console mark there. In those two engines Playwright saw requests and then aborted them, so connections never reached the proxy, and no compiled scripts are reported. Name lookups were not observed in any engine. No keyboard, animation or scroll events were sent, and each run waited 120 ms. Tree equality carries the safety argument; the activity counts mostly guard it.
- **Links and encoding.** A click on an `http` or `https` link makes a request by design, and the probe did not click those, so the pass holds only without user action. Only `file:` URLs were loaded: a server's character set header or a user's encoding override beats the meta declaration, which is the earlier ISO-2022-JP route.
- **Interaction.** Only synthetic events on the top document ran; no real clicks, scrolling, frames or link following. A page with scripts that read the file, such as a reader app, was not tested; ids can shadow window properties there.
- **Large files.** No 200 MiB file was opened in a browser.
- **Shared tables.** The writer and checker share the element and attribute tables; an error there would pass both. No one outside this experiment compared the grammar to the HTML standard.
- **Proof.** Random tests with these seeds, and three engines at one version, cannot show that no bypass exists. The argument that a well-nested file of this form parses the same in every compliant engine rests on the standard and is not proved here.
- **Concurrency, Node 26, Linux and unmeasured limits** for nodes, text and attributes under the form.

## Recommendation (opinion): ship browserless output only in this form, after three more checks

1. Treat browserless output as a separate, narrower product: it ships only in this form, with the dropped content reported as losses.
2. Keep the browser verification of the plan wherever a browser exists; this form adds a path, not a replacement.
3. Before shipping, run a deployed Workers test, measure the loss on real pages, and have the grammar reviewed against the HTML standard by someone who did not write it.
4. Keep the differential test (parse in each engine, compare to the checker's tree) as a regression test on every engine upgrade, and add the two found bugs as fixtures.
