# Verifying a skeleton with tokens held up once hardened, and Chrome verified 500 MiB of whole output

> Decided by the owner on 2026-12-05: see D20 in the [plan](../../plans/packmein-v1.md).

As of December 2026. Experiment E8, run on 2026-12-04. Code is in `spikes/skeleton-verification/` on branch [`spike/e8-skeleton-verification`](https://github.com/permpress/packmein/tree/spike/e8-skeleton-verification/spikes/skeleton-verification) (commit `8887bc8`), which is never merged. Raw results were written outside the repository and are not committed.

## The verdict is "partly": the skeleton design needs four changes, and whole-bytes verification is possible with limits

The experiment asked which of two designs the packer should use. Design A verifies a skeleton, the output with short tokens in place of base64 data, and then replaces the tokens. Design B verifies the whole bytes, with a size cap. Both were built and attacked.

| Part | Result | Evidence |
|---|---|---|
| A: nothing it releases runs code or makes a request, policy removed | Fails as drafted in one class (serializer-written `data:` holes), passes once hardened | 131 hand-built attacks, 1,500 generated pages, 6,000 skeleton mutants, 14 CSS cases. Released files were inert, except two CSS cases (a relative `url()` and an `@import` of a `text/css` address, both known to be outside what the verifier judges) and where the serializer was made to write `iframe src`, `object data` or `embed src` with an HTML type: the drafted scan released them and they ran code. A strict scan stopped them |
| A: the replacer's own checks catch every lost, duplicated, moved or forged token | Partly | The drafted checks caught 11 of 28 token attacks; with an anchor on each token, 27 of 28; the verifier's handler check caught the last. Of the 17 the drafted checks missed, the verifier's tree match caught 12 and its scan 5 |
| B: a 200 MiB output verified in Chrome | Pass, with limits | 3.9 s, 199 MiB peak in Node, 2.1 GiB in Chrome; 500 MiB worked; 600 MiB, one 100 MiB message and Chrome's `setDocumentContent` at 200 MiB failed |

Opinion: both designs work for the sizes of the large-page experiment, so the choice rests on cost and reach, not on feasibility. The recommendation is in the last section.

## The skeleton design was built from the todos and attacked at three layers

The spike has a serializer written from B9a and B9b, a packer written from B9c (spool, chunk-wise base64, the token check, replacement) and a verifier written from B9d. The verifier runs Chrome's `DOMParser` in the harness's sealed Chrome and judges the tree in Node. A page model goes in. A skeleton, the intended tree, and the final bytes come out.

Versions: macOS 27.0.1 on an Apple M1 Pro with 16 GB, Node 24.19.0, Google Chrome 158.0.8127.108 headless, Playwright 1.65.2's Firefox 159.0 and WebKit 27.2 from the local cache. Nothing was downloaded. Other work shared the machine, with load averages from 5 to over 100, so times are rough.

```sh
cd spikes/skeleton-verification && npm install   # playwright-core 1.65.2 only
node run-checks.mjs && node run-attacks.mjs && node run-css.mjs
N_MODELS=1500 N_MUT=6000 LOAD_CHROME=600 LOAD_OTHER=150 CALIBRATE=600 SEED=1 node run-fuzz.mjs
./run-big.sh "A none 200 single" "B fetch 200 single"     # one huge case per process
```

Every released file was written without its policy meta element (at every `srcdoc` depth), and in half the runs without `sandbox=""` on frames. It was loaded from disk with scripting on, behind the harness's sinkhole proxy. A probe walked the loaded tree, including shadow roots and readable frames, and sent synthetic events to every element. The run counted requests, connections, compiled scripts, console output and dialogs. It also compared the loaded tree with the intended tree after token replacement, which is the main check: it shows that the final bytes parse the way the verifier read the skeleton. The probe saw no frame content when `sandbox=""` stayed, so the sandbox-free half exists to give hostile content every chance.

The oracle has blind spots. In Firefox and WebKit the run drops every `file:` request and sees no compiled scripts, so a handler that throws nothing leaves no trace there; one planted relative `url()` was a request in Chrome and invisible in Firefox. Chrome's frames were not auto-attached, the quiet window was 120 ms, and synthetic events do not bubble. Tree equality is the main safety evidence; the activity counts are a second layer that is weaker outside Chrome.

Each attack was packed four ways. First as the todos draft it, then with an anchored replacer (each token must follow `data:<its type>;base64,` and precede a double quote or `&`), then with the anchor plus a strict scan in the verifier, and last with every check off, to show which attacks are active at all. The anchor rule is the one that was tested; other end characters were not.

## With the anchor and the strict scan, no released file was active, and eighteen active attacks were stopped

| Group | Attacks | Released as drafted | Released, strict | Active when loaded unchecked |
|---|---|---|---|---|
| E4's two bypass inputs, as page text, as attributes, in frames, raw in the skeleton, and with a token in the tag name | 13 | 6 | 6 | 6 |
| E2's review inputs and parser differences (SVG style in `select`, ISO-2022-JP, byte order mark, quirks mode, `textarea` trick) | 11 | 2 | 2 | 5 |
| Resource labelled with a bad or odd media type, SVG or HTML bytes under an allowed type, resource on a slot that is not allowed | 25 | 25 | 25 | 0 |
| `data:` and remote addresses written as page strings | 14 | 14 | 14 | 0 |
| Tokens lost, repeated, moved, swapped, retyped, extended, unknown | 28 | 0 | 0 | 4 |
| Tokens forged by page text | 13 | 8 | 8 | 0 |
| Quote, comment and tag closers around images; all 64 base64 symbols | 3 | 3 | 3 | 0 |
| `srcdoc` nesting at depth 3, 8 and 10, and tampering inside frames | 7 | 3 | 3 | 3 |
| Page head tricks (charset, refresh, base, link, 200-character `lang`, body handlers) | 3 | 3 | 3 | 0 |
| Serializer made to write a hole (resource of type `text/html` on `iframe src` or `object data`, and two more) | 4 | 4 | 0 | 2 |
| **All** | **121** | **68** | **64** | **20** |

Twenty attacks were active in Chrome when loaded with every check off. Eighteen were rejected, and the other two are the poisoned cases discussed below. Of the 68 released cases, 37 were neutralized by the throwaway serializer before any check ran (it dropped the hostile attribute, element or type), so those rows test its drop rules and not the verifier or the replacer. The released files were loaded in Chrome, Firefox and WebKit, each with and without `sandbox=""`, 136 loads per engine. In every engine the loaded tree equalled the intended tree, and the only active loads were the poisoned ones: four per engine.

E4's two bypass inputs are inert as page text, as attributes and inside a frame, because under this design the packer never searches for base64. They are only strings. As raw bytes in the skeleton they were rejected by the verifier (`depth`, `violation`). With a real token as the tag name they were rejected by the token count or by the verifier, and all six raw variants (with or without a token) were active when loaded unchecked.

### The drafted step 4 caught 11 of 28 token attacks, and an anchor caught 27

- **Lost, repeated and unknown tokens** were all caught by the drafted step 4 (11 of 28). It does not catch a token that moved but is still there once.
- **Moved, swapped, retyped and extended tokens** (17 more) were caught by the verifier: 12 by the tree match, because the intended tree holds each token in one attribute, and 5 by its scan (`style` element, `href`, a bare `src`, a handler). One attack, a quote and a handler after the token, was caught only by the verifier's handler check, not by the anchor.
- **The anchor** (`data:<type>;base64,` before, a double quote or `&` after) caught 16 of the 17 without the verifier. It is cheap, runs in the replacer, and does not depend on the verifier's reading. Opinion: it should also protect the CSS case below, although the anchor as tested expects a double quote after the token and rejected the single-quoted and unquoted forms.
- **Forged by page text.** With the prefix `pmtoken` and a counter, a page that splits the prefix across two text operations, or around an element the serializer drops, makes the prefix appear in the output although no single string held it. Seven attacks split the prefix. The drafted step 4 failed closed on five; the other two were released and inert (a kept element whose handler was dropped, and a prefix split by surrogates and NUL, which in fact never split it). The capture fails closed (opinion: a page, or third-party text on it, can block its own capture). A random nonce prefix removed the problem in the one case tried with it; the other cases were not rerun with a nonce.

## One real gap: the verifier's scan let `data:` addresses through on any element

Four attacks made the serializer itself write a hole: a resource of type `text/html` on `iframe src` and on `object data`, an SVG type on `embed src`, and an HTML type on `img src`. The exact tree match cannot help, since the serializer's own tree holds the address. With the verifier of B9d as drafted, which accepts any `data:` address in a loading attribute, all four were released, and the first two ran a script and made a request with the policy removed in Chrome, Firefox and WebKit.

A scan that accepts a loading attribute only as `data:<allowed type>;base64,<base64 characters>` on `img src`, `video src`, `video poster`, `audio src` and `source src`, and requires `sandbox=""` on every `iframe` and bans `object`, `embed` and `applet`, rejected all four and still accepted the other 64 released cases. In those four, the first rule to fire was the one on the base image, so a second run left that image out: the rules for `iframe` without `sandbox`, `object` and `embed` then rejected the `iframe`, `object` and `embed` cases, each alone. Opinion: this gap is not specific to either design, since whole bytes with the lax scan would see the same addresses; that was not run. It is a flaw in the drafted scan, found here.

Resource bytes are never inspected by either design. SVG and HTML bytes labelled `image/png`, `image/jpeg`, `video/mp4`, `video/webm`, `audio/ogg` and `audio/wav` (six of the ten allowed types), used on `img`, `video`, `audio`, `source` and `video poster`, made no request and ran no script in any engine. Firefox printed media-decoder warnings. The media type allowlist is the only control over what the bytes are. In the CSS case it is the only control as well: an `@import` of a `text/css` address (a type only a deliberately relaxed list allowed) that held a stylesheet with remote addresses made requests for both remote addresses in Chrome, and at least as many in Firefox and WebKit. Chrome refused to treat an address labelled `font/woff2` as a stylesheet; Firefox and WebKit logged a refusal.

## The CSS cases show the anchor needs rules per context, and that the styles step must write its own

The styles step will put tokens inside `url()` in style text. A preview serializer wrote tokens as `url("data:<type>;base64,<token>")`, quoted, single-quoted and unquoted, in `@font-face`, `background`, `image-set()`, a comment and a frame. All 14 cases ran with the style element allowed in the scan.

- The correct forms were released and inert in all three engines. A token cannot close a quote or a comment, since base64 holds none of `"`, `'`, `*`, `<`, `>`, `)` or `-`.
- A token moved to `url("TOKEN")` or `@import "TOKEN"` was rejected by the tree match (the style text is a text node) and by the anchor. Unchecked, both made a request for a `file:` address built from the base64, which contains `/`.
- The anchor rejected the single-quoted and the unquoted forms of the correct case too, because it expects a double quote or `&` after the token. It also rejected a single-quoted HTML attribute that was inert. The anchor rule needs end characters per context;
- Page CSS with a relative `url()` and no token was released and made a `file:` request. The verifier cannot judge CSS, so the styles step must rewrite it, as E2 said.

## Generated pages and mutants released nothing active in Chrome

Ten attacks were added after the first review: the three poisoned cases without the base image, tokens after `&#` and `&amp` in text and inside a `srcdoc` with bytes whose base64 starts with digits, a single-quoted attribute, a token in a `textarea`, a 300,000-byte resource across 262,144-byte chunks, and bytes whose base64 spells handlers.

- The three poisoned cases were released by the drafted scan, active in Chrome, and rejected by the strict scan, each by its own rule.
- The `&#` and `&amp` cases were rejected, by the tree match and by the anchor. One unchecked copy made a `file:` image request, which shows the place matters.
- The single-quoted attribute was released and inert; the anchor rejected it. The `textarea` case was rejected.
- The 300,000-byte resource and the handler-spelling bytes were released and inert. `run-checks.mjs` compared the chunked base64 with an independent encoding for 793 chunkings and lengths.

Generated runs (seed 1; the code is in the spike's `run-fuzz.mjs`). A first run with larger counts was killed by the system after about 45 minutes on a loaded machine and left no result, so this run is smaller.

- **Generated pages.** 1,500 hostile page models with random elements, attributes, shadow roots and frames; 294 were released and 1,206 were rejected at the verifier. The run did not record the reasons for model rejections, so it says nothing about false rejection on real pages. 150 released models were loaded in Chrome, with and without `sandbox=""` (300 loads), and the first 75 of them in Firefox and WebKit (150 loads each). The loaded tree equalled the intended tree in every case, and no request, script or dialog was seen in Chrome.
- **Mutants.** 6,000 skeletons were mutated by one to three byte edits near tokens and `srcdoc` values (snippets, deletions, copied, moved, swapped and retyped tokens, charset and quote changes). 5,821 changed the skeleton. The drafted checks rejected 5,787 and released 34 changed skeletons: 2,847 by tree mismatch, 2,670 by the token count, 250 by the scan, 12 by frame depth and 8 by a closed shadow root. All 34 released mutants were loaded in Chrome with and without `sandbox=""`; none was active. Firefox and WebKit loaded model files only, since mutants came later in the queue, so they did not load any mutant.
- **Calibration.** 600 rejected mutants were loaded with every check off: 31 (5.2 percent) were active. The generator reaches active content in a small share, so a result of zero active released mutants is weak evidence with 34 files.
- **Four files differed in Chrome.** Two released mutants had whitespace or a slash inserted into the policy meta, so the oracle's exact-text strip left the policy on. Stripped with a tolerant pattern, the four files (two mutants, each with and without sandbox) loaded with no activity in all three engines; their trees were not compared again, and the recheck output was not saved. The oracle had a gap here, and only that recheck covers mutants of the policy meta.
- **Firefox flagged 14 loads and WebKit one.** The 10 recorded Firefox cases were media-decoder warnings for image-typed addresses on `video` or `audio` elements, which the oracle's filter missed by wording; the other 4 were not recorded. Pairing a slot with a type is not enforced and not tested. WebKit made one `blob:null` image request, its own handling of a `data:` address with SVG bytes; no connection reached the sinkhole.


## Whole bytes verified in Chrome up to 500 MiB, by a route the drafted call does not use

Each case ran in its own process. Times run from process start to the end of the case, so they include about 0.9 s of Chrome start and the writing of the file. A fetch of 200 MiB took about 2.5 s from request to verdict.

The output was written to disk by a streaming writer, with one image of 10, 50, 200, 400, 500 or 600 MiB of output, or many images of 100 KiB. Resource bytes are a valid 1 by 1 PNG followed by a seeded keystream, so Chrome keeps the address and decodes a tiny image.

Peak memory of Node is the maximum resident size from `/usr/bin/time -l`. Peak memory of Chrome is the sum of resident sizes of every process below the driver, read every 150 ms. A Chrome with a blank page uses about 700 MiB, shown by design A.

Whole-bytes verification returns the parsed tree with attribute values over 64 KiB replaced by their length and SHA-256, and Node compares that with the intended tree, built the same way from regenerated bytes. Every `ok` below is a tree match on the whole bytes.

| Output (single image) | A: skeleton only | B: page fetches from a loopback server | B: chunks of 4 MiB by `Runtime.evaluate` | B: Chrome loads the file, the loaded DOM is read |
|---|---|---|---|---|
| 10 MiB | 1.0 s; Node 193; Chrome 719 | 1.3 s; 198; 961 | 1.1 s; 233; 1,040 | 1.1 s; 200; 1,028 |
| 50 MiB | not run | 1.7 s; 198; 1,180 | 2.3 s; 236; 1,239 | 1.6 s; 198; 1,099 |
| 200 MiB | 1.4 s; 197; 746 | 3.9 s; 199; 2,105 | 4.9 s; 331; 2,083 | 2.9 s; 201; 1,917 |
| 400 MiB | not run | 7.7 s; 199; 2,624 | not run | not run |
| 500 MiB | not run | 9.3 s; 199; 2,723 | not run | not run |
| 600 MiB | not run | fails, see below | not run | not run |

Cells show time, then peak resident size in MiB for Node, then for Chrome. With many 100 KiB images (1,536 at 200 MiB) the 200 MiB run took 3.2 s with Chrome at 1,934 MiB for the fetch route, and 1.6 s with Chrome at 694 MiB for the skeleton. Chunks of 1 and 16 MiB at 50 MiB took 2.4 s each. At 200 MiB, chunks of 16 MiB took 5.6 s with Node at 381 MiB. Opening the 200 MiB file from design A in Chrome took 2.3 s and the image decoded, so a 200 MiB `data:` address loads in this build.

The transfer routes that failed or hung are the ones the todo's drafted call would use:

| Route | Result |
|---|---|
| `verifyBytes` as drafted: Node decodes the bytes, sends the whole text in one `Runtime.evaluate` | Worked at 10, 50, 64, 80, 90 and 96 MiB (a 96 MiB run took 3.9 s, Node 874 MiB, Chrome 1,602 MiB). At 100 MiB it hung until the 600 s limit, with no error, in two runs. One 200 MiB run also hung to its 900 s limit, on a machine with a load average over 100; that run does not separate the cause from the load |
| The parsed tree returned by value, as B9d returns it | 50 MiB: 6.7 s, Node 645 MiB. 200 MiB: 66 s, Node 2,072 MiB, Chrome 2,220 MiB. It finished, expensively |
| `Page.setDocumentContent` with the whole text | 10 MiB failed in the harness (the page had no secure context for the digest call; the next runs used a loopback page). 50 MiB worked (2.4 s, Node 495 MiB). At 200 MiB Chrome exited after 205 s |
| One 600 MiB string | The page's `TextDecoder` returned an empty string without an error, because it is over the 512 MiB string limit of V8. The verdict was a mismatch only because an empty page has no doctype |

Opinion: a whole-bytes verifier needs a cap near 400 to 500 MiB of output, a route that streams (loopback fetch, or chunks of 4 to 16 MiB), and a length check before decoding, since decoding past the limit does not fail by itself. With those, Chrome used about 7 times the output at 200 MiB and 4 times at 500 MiB, above a baseline of 700 MiB. Node's stays flat if the intended tree names a large value by length and hash.

## Recommendation (opinion): verify the skeleton, with four changes; keep whole-bytes verification as an option

I recommend design A, with these changes to the todos:

1. A random nonce for the token prefix, instead of `pmtoken` plus a counter checked against page strings.
2. An anchored check on each token in the packer, in addition to the count.
3. An allowlist scan in the verifier for loading addresses, `sandbox=""` on every `iframe`, and no `object`, `embed`, `applet`, `frame` or `frameset` (the last two were not tested).
4. E8's attacks added to the hostile cases.

Reasons (reasoning from the runs, not tests): it needs no transfer of large bytes, so none of the limits above applies. It should suit the in-page route and Workers, where holding the whole output is the risk; neither was tried. The attacks that released active content all needed a hole in the serializer or the scan, which B would share. What B gains and A gives up: B checks the replacer, the encoder and the anchor logic, the new code that A adds, and it needs no reading of the HTML tokenizer to argue safety.

A mix is the alternative worth keeping: A always, and a whole-bytes pass on routes that drive Chrome, up to a proposed cap (64 MiB would stay under the 96 MiB where one message worked, but the figure is not measured as a best choice), as a second line. It guards the replacer against its own bugs at a cost of a second transfer. B alone is feasible on the Chrome route, and drops tokens, the token check and the replacement walk, at the price of the streaming verifier and a cap.

| Todo | Under A (recommended) | Under B | Under the mix |
|---|---|---|---|
| B9a | Nonce prefix; tokens stay | No tokens; the intended tree names a large value by length and SHA-256 | As A, and the whole-bytes pass derives its intended tree by replacing tokens with real base64 or digests |
| B9b | No change | The same change as B9a for tokens in frames | As A |
| B9c | Anchor in step 4; verify the skeleton, then write | Drop steps 4 and 6's replacement; write to the spool, verify the spool, then the sink; cap output at 400 MiB | A, but step 6 writes to the spool; verify the spool on Chrome routes up to the cap; then copy it to the sink |
| B9d | Allowlist scan, with `frame` and `frameset` banned too; skeleton goes in one message | Allowlist scan; a streaming `Verifier` (loopback fetch or chunks); decode length check; digest-valued trees | A, plus digest-valued trees and a length check; a streaming `Verifier` only if the cap is raised above about 90 MiB |
| Plan 5.2 | "verifies a skeleton, then writes the same skeleton with tokens replaced"; the transfer sentence points at this page | Keeps "verifies the bytes it will write" and adds the cap and the streaming rule | Both sentences |

## Much was not tested

- **The in-page route.** Chrome was driven from outside. A page parsing its own output with its own `DOMParser`, its memory, and a hostile page that patches the DOM were not tried. Trusted Types was not tried.
- **Workers and Browser Run.** Nothing ran there. The earlier experiment found 31 MiB messages pass and 33 MiB fail on that route, so the whole-bytes route would need chunks of 8 MiB or less, and its time over the network is unknown.
- **Real pages.** All inputs are synthetic. The serializer is a throwaway from the todos, not the product's.
- **Unreported runs.** A 200 MiB many-image literal run was killed by me (exit 143) and a second 200 MiB single literal run left no result; neither counts as evidence.
- **Variance.** Most large cases ran once, on a loaded machine (the 100 MiB single message ran twice). Firefox and WebKit ran the attacks, the CSS cases and a few model files from the generated run, not generated mutants and not the large files.
- **Attack classes not tried.** Tokens inside `style` attributes and after CSS escapes; a skeleton changed between verification and writing, or a spool or sink error that leaves a truncated file; the nonce prefix in the generated runs; slot and type pairing (a `video/webm` label was accepted on `video poster`); other quote styles in every context. Several attack names promise more than they do: the 200-character `lang` case, the 1,024-byte case and one nested-escape case did not test their stated target, and two pairs of attacks are duplicates.
- **What the bytes are.** Media decoders were not fuzzed. SVG and HTML bytes under image and media types were inert, which is one bypass class and not all.
- **Interaction.** Only synthetic events on the top document and readable frames. No real clicks, links, keyboard, scrolling or name lookups. The sinkhole saw no connection that was not a loopback one, but name lookups were not observed.
- **Other parts of whole-output verification.** A page of 1 million nodes at 200 MiB; concurrent captures; Node 26; Linux; a Chrome other than 158.
- **Proof.** Random mutation with these seeds cannot show that no bypass exists. The claim that base64 changes a parse only in a tag name, an attribute name or after `&` is my reading of the HTML tokenizer and is not proved here.
