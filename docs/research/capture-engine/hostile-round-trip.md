# Hostile round trip partly passes: tightened output stayed inert, but parse5 8.1.1 misses markup that Chrome 158 parses

**As of December 2026.** Experiment E2 asked whether hostile or invalid page structures survive saving and re-reading. Code is in `spikes/hostile-round-trip/` on branch `spike/e2-hostile-round-trip`, commit `e3bd190`. It is throwaway code and is never merged.

## The verdict is "partly"

The pass condition was no script, event handler, script address or remote reference after re-parsing, with structural differences detected.

| Part | Result | Evidence |
|---|---|---|
| Tightened serializer output stays inert in Chrome | Pass | 72 hand-written cases and 10,000 generated trees: no code ran and no request reached the local sink |
| Chrome `DOMParser` verifier detects structural differences | Pass | Same release or reject verdict as a real file load on all 10,000 generated trees |
| `parse5` verifier detects structural differences | Fail | Released 1 of 10,000 trees that Chrome reads differently |
| `parse5` verifier finds active content in arbitrary markup | Fail | Passed a `<select>` string whose handler ran in Chrome |

Recommendation: keep the design that verifies before release, but do not treat a `parse5` tree check as sufficient. The fallback in the plan, tightening rules, applies to the verifier more than to the serializer.

## The setup compared two serializers and several verifiers

Versions: macOS 27.0.1 on arm64, Google Chrome 158.0.8127.89 headless with temporary profiles, Node 24.19.0, parse5 8.1.1 (with entities 9.0.0) and playwright-core 1.65.2. The licenses are MIT, BSD-2-Clause and Apache-2.0 for the three packages.

```sh
cd spikes/hostile-round-trip
npm ci
node run.mjs --seed 1 --fuzz 10000 --soup 20000 --soupnav 4000 --css 4000   # about 24 minutes
```

`make check` and `make test` passed in the spike worktree before the commit; the repository's code gates are still stubs.

Three outputs were compared:

- **Naive:** `outerHTML`, as a positive control.
- **First version:** a literal reading of the serializer rules in the research report.
- **Tightened version:** the rules listed below. It records an intended tree beside the string.

A verifier releases a file only if it finds no violation and its parsed tree equals the intended tree. The `parse5` verifier collected violations with scripting both on and off. Chrome was tried as `DOMParser` and as `Document.parseHTMLUnsafe`.

The referee was a real `file://` load in Chrome with scripting on. The harness sent synthetic events to elements, watched for a console marker, and counted requests and connections at a loopback server. Chrome could resolve no other host. Safety results for the tightened version were taken without the content security policy, so the policy could not hide a fault.

## Planted faults showed which checks have blind spots

Fourteen hand-written bad files were each given to every check.

| Check | Flagged | Missed |
|---|---|---|
| `parse5` tree | 13 of 14 | Image with a handler inside `<select><div>` |
| `parse5` tokenizer only (added during the experiment) | 14 of 14 | None |
| Chrome `DOMParser` | 14 of 14 | None |
| Chrome `parseHTMLUnsafe` | 13 of 14 | Handler inside a closed declarative shadow root |
| Walking the DOM of the loaded file | 13 of 14 | The same closed shadow root |

The closed shadow root case ran its handler and made a request, although two of the checks saw an empty `div`. A planted `preconnect` link and an SVG `set` animation were flagged statically, but the load showed no connection and no code.

## The tightened serializer released nothing active

### Hand-written cases cover each listed vector

The 72 pages were built by script in a live document. They covered invalid nesting, `style`, `noscript`, `template`, `plaintext`, `xmp` and comment breakouts, SVG and MathML namespace confusion, attribute names, nested `srcdoc`, declarative shadow templates, CSS escapes and form clobbering.

| Output | Cases active when loaded | Released by `parse5` | Released by `DOMParser` |
|---|---|---|---|
| Naive | 36 | 32 | 31 |
| First version | 15 | 28 | 30 |
| Tightened | 0 | 56 | 58 |
| Tightened, with the policy | 0 | 56 | 58 |

No first-version file that was both active and released was seen. One naive file was active and released by `parse5`: the `<select>` case.

All 11 cases marked "must be rejected" were rejected, including invalid nesting inside a `srcdoc` frame. A style element containing a closing style tag was neutralized and released.

Both verifiers rejected 14 tightened cases: 11 for nesting or stray text, plus nested forms inside MathML, a `<select>` holding invalid children, and the `srcdoc` nesting case. `parse5` also rejected two cases that Chrome released, both involving `<select>`.

### Generated trees found no active content

Seeds 1 to 10,000 each built one tree in an inert document from `createHTMLDocument`. Even seeds used a mild vocabulary and odd seeds a chaotic one.

| Measure for the tightened version | `parse5` | `DOMParser` |
|---|---|---|
| Released | 7,853 | 7,884 |
| Released, but the file load differs | 1 | 0 |
| Rejected, but the file load matches and is inert | 32 | 0 |
| Outputs with a safety violation | 0 | 0 |

No marker, request or connection appeared in 10,000 loads. `parse5` released 4,639 of 5,000 mild trees and 3,214 of 5,000 chaotic ones. The load comparison covered 221 `srcdoc` frames. `parseHTMLUnsafe` released the same number as `DOMParser`.

Of the 32 false rejections by `parse5`, 31 outputs contained `<select`. The other one differed inside a shadow template.

The first version, on seeds 1 to 2,000, ran no code but made 3 requests. Both main verifiers released 10 files that differed when loaded. The eight recorded examples, of ten, were lone surrogates: the verifier checked the string in memory, while the file held a replacement character.

### Random stylesheets made no request after rewriting

Seeds 1 to 4,000 each built a stylesheet from rules with escapes, `@import`, `image-set`, `var()` and random damage. Unchanged, 2,515 sheets made a request. After the rewrite, none did. This test used real requests because the static verifier shares the CSS scanner with the serializer.

## `parse5` and Chrome disagree, mostly around `<select>`

Chrome 158 keeps elements inside `<select>` that `parse5` 8.1.1 drops. 8.1.1 was the latest `parse5` on the npm registry when checked.

| Markup | `parse5` 8.1.1 | Chrome 158 |
|---|---|---|
| `<select><div><img src=x onerror=1></div></select>` | Empty `select`, no violation | Keeps `div` and `img` with the handler |
| `<select><option><a href=javascript:1>x</a></option></select>` | Text only | Keeps the link |
| `<select><button><selectedcontent></selectedcontent></button></select>` | Empty `select` | Keeps both elements |
| `<template><title></title><tbody></tbody></template>` | Keeps `tbody` | Drops `tbody` |

The last row also holds inside a declarative shadow template. It produced the single false release among the generated trees.

Seeds 1 to 20,000 also built random markup strings.

| Comparison | Strings | Trees differ | Violation seen only by Chrome | Only by `parse5` |
|---|---|---|---|---|
| `parse5`, scripting off, against `DOMParser` | 20,000 | 668 (134 without `<select`) | 129 (1 without `<select`) | 1 |
| `parse5`, scripting on, against a load with scripts blocked | 3,999 | 129 (27 without `<select`) | 33 (0 without `<select`) | 0 |

One of the 4,000 loads failed and was not investigated. "Without `<select`" is a text search, not a diagnosis of each difference. The `DOMParser` violation found without it was a `srcdoc` attribute on `head`, which loads nothing.

## A flat tokenizer pass and a canonical-form rule narrow the `parse5` gap but do not close it

Two extra `parse5` checks were added. The first judges every start tag from the tokenizer alone, so no tree rule can hide a tag. It also scans style text. The second, the canonical-form rule, requires that every `<` able to open markup is a real tag or doctype in that flat reading, with no comments.

- All 72 tightened cases and all 10,000 tightened trees were canonical.
- The tokenizer pass missed 6 random strings that `DOMParser` flagged. Each of the 6 findings was only `srcdoc` on an element other than `iframe`.
- A crafted string, `<textarea><a x="</textarea><select><img src=x onerror=1></select>">`, passed both the tree and tokenizer checks. The canonical-form rule rejected it.
- The tokenizer pass wrongly flagged 2 of the 7,853 released trees. One was style text starting `&lturl(`; the other was `href` on MathML `annotation-xml`.

Opinion: for a document that obeys the canonical-form rule, the flat reading should include every tag any parser state can produce. That argument is not proven here. It covers which tags appear, not how their text and attributes are read, and does not detect the `template` structure difference.

### Review passed inputs that made requests or ran code

Each input below, given to Chrome 158, passed the tree check, the tokenizer pass and the canonical-form rule. Reproduced on 2026-12-03. They had no intended tree, so an exact match against a correct one should reject them.

| Input | Effect when loaded |
|---|---|
| SVG `style` text split by a tag, inside `<select>`, also within `iframe srcdoc` | Made a request |
| SVG `mask` and `cursor` attributes with remote `url()`, inside `<select>` | Made requests |
| A file declaring the ISO-2022-JP character set, with escape bytes inside attributes | Ran an event handler |

## The failures imply these rules

### Verifier rules

Proposed, awaiting the owner. The combination in rule 2 is unproven.

1. Verify the encoded bytes that will be written. Require UTF-8 and the serializer's character set declaration first in `head`, and reject any other declaration. Review ran a handler through an ISO-2022-JP file that passed all three checks; this extra requirement is untested.
2. Outside browsers, require the tree check, the tokenizer pass and the canonical-form rule. Reason: `parse5` alone missed live handlers.
3. In a browser, verify with `DOMParser`, which leaves shadow templates visible, and apply the shadow rule yourself. `parseHTMLUnsafe` hid a closed root.
4. Never emit or accept a closed declarative shadow root.
5. Release only on an exact tree match, including each `srcdoc` frame.
6. Never forward an uploaded file's bytes on the strength of these `parse5` checks.
7. Add `parse5` and Chrome differences as regression fixtures, and rerun the differential test on every Chrome or `parse5` upgrade.

### Serializer rules

| Rule | Failure seen without it (naive or first version unless noted) |
|---|---|
| Read the DOM through saved prototype getters | Controls named like DOM properties made the first version drop a whole form, yet release the file |
| Join all text of a `style` element before rewriting it | A closing tag split across two text nodes ran code |
| Scan CSS by tokens, with escapes decoded; neutralize `@import`, remote strings, and `var()`, `attr()` or `if()` inside image functions | Pattern replacement let CSS requests through |
| Leave no `<` in style text that could open markup; write it as a CSS escape | Precaution for parsers that ignore `style` in some position; no tightened-version failure prompted it |
| Drop `script`, `noscript`, `noembed`, `noframes`; turn `plaintext` and `xmp` into `pre`; emit no `iframe` text | `xmp`, `noembed` and `noframes` breakouts ran code |
| Reject HTML-namespace `svg`, `math`, `image`, `mglyph` and `malignmark` | The first tightened draft kept HTML `mglyph` under `mtext`; Chrome read it as MathML and ran code when the rejected file was loaded (seen during development, not in the committed run's results) |
| Allow SVG and MathML elements by list, and only under a parent where the parser can create them | Namespace confusion cases ran code |
| Check attribute names by case: HTML names lowercase only; drop `on*` in any case | An uppercase `ONERROR` ran code after re-parsing |
| Derive prefixes from the attribute's namespace, and judge addresses by local name | `zz:href` and `xlink:href` on SVG `image` kept remote addresses |
| Allow only `data:` media or fragments for loaded resources; list allowed link schemes | SVG `image`, `use` and `feImage` made requests |
| Keep fragment links as written | The first version turned `#1` into a `file:` address holding a local path |
| Drop `link`, refresh metas, `base` and SVG animation elements | Head hazards made a request |
| Strip `shadowrootmode` and related attributes from page elements | A page's own template turned into a shadow root |
| Replace lone surrogates and NUL; write carriage return as a character reference; add the extra newline in `pre`, `textarea` and `listing` | Silent text changes, which the verifier either rejected or, for surrogates, missed |
| Always produce `head` and `body`, with the charset and policy first | Needed so the string and intended tree agree |

Invalid nesting is not repaired. The tightened version emits it, and verification rejects the whole capture.

## Fail-closed behaviour has costs the plan should address

Script-built pages can hold nesting that HTML cannot express, so a whole capture is refused. Opinion: the packer should repair the offending node and report a loss, then verify again. Repair was not tested.

With `parse5` as the verifier, pages using the newer `<select>` content would be refused in Node, Bun and Workers. Options are to flatten that content, wait for parser support, or verify in Chrome where one exists.

The serializer cannot see a closed shadow root from page script. The tightened version released that case with the content missing and no loss recorded. The report needs a host hook or an explicit limit.

## Much was not tested

- Firefox, WebKit, older Chrome versions, headed Chrome, Bun and Workers.
- Any real web page.
- `css-tree`: the experiment used its own small CSS scanner.
- Fetching and inlining resources; the serializer drops remote references instead. Contents of `data:` addresses were not inspected.
- Generated trees in a live document with frames and running scripts; they were built in inert documents.
- Generated trees with the content security policy on.
- Page code that replaces built-in functions before the serializer runs.
- Cross-origin frames, closed-root resolvers, XML and XHTML documents, and quirks-mode pages.
- Very large or very deep trees, secret removal and form state.
- Real user input, following `http` links, and DNS lookups.
- Re-sanitizing an untrusted upload by parsing with `parse5` and serializing again.
- An attribute allow-list for HTML; the tightened version still blocks attributes by name.

Agreement between `DOMParser` and the file load compares one Chrome build with itself. Random testing with these seeds cannot show that no other bypass exists.

## Note, 2026-12-05: form clobbering

Running the cases through the packer (B9e) showed one gap in the verifier rules. A control named like a form property (`attributes`, `childNodes`, `nodeType`) shadows that property on the form, so a verifier that read `form.attributes` missed a planted `onclick` and refused clean pages. `parseTree` now reads every DOM property through the prototype getter.

