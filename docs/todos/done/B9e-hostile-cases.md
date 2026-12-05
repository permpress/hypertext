# B9e: Run E2's hand-written hostile cases through serializer, packer and verifier

| Field | Value |
|---|---|
| ID | `B9e` |
| Status | `done` |
| Plan | [packmein v1](../../plans/packmein-v1.md), sections 5.2, 5.7, 7.1 and 9.2 (row 9), decision D16 |
| Depends on | B9c, B9d |
| ADRs | [0005](../../decisions/0005-verify-saved-files-in-a-browser.md) |
| Branch | `test/b9e-hostile-cases` |
| PR title | `test(harness): run the hostile cases of E2 through the packer and a browser verifier` |
| Size | M (planned 350 to 400 lines; the cases are data, kept in separate files so no function passes 100 lines) |
| PR | [#51](https://github.com/permpress/packmein/pull/51) |

## Goal

Prove, in a real Chrome, that the packer releases nothing active and rejects what the verifier cannot match. Each hand-written case from E2 runs as records through `pack`, with `verifyBytes`' browser parse as the verifier. Each file that is released is opened offline and must show no script, request or connection. This is the proof the plan's row 9 asks for ("Hostile cases from E2").

## Context

- [E2 result](../../research/capture-engine/hostile-round-trip.md): the 72 hand-written cases (list by topic), the 14 planted bad files, the three review inputs that passed a tokenizer check, the table of `parse5` and Chrome differences, and "Verifier rules" 1 to 5.
- E2's code is on branch `spike/e2-hostile-round-trip` (commit `e3bd190`), file `spikes/hostile-round-trip/src/cases.js` (96 lines, cases built by script inside a live document, each marked `reject` or `neutralise`) and `run.mjs`. It is never merged and ours; read it for the case list and write the cases afresh as records.
- [E4 result](../../research/capture-engine/large-page-memory.md), "Review found two ways to slip a live handler past the elided check": two inputs that B9c's placeholder scheme must survive.
- `packages/harness/src/open-offline.ts` (`checkOffline`) and [B4c](B4c-browser-scripts-secrets.md): the offline check with its scan, policy messages, sinkhole and script reports. This is the referee.
- [B9c](B9c-spooling-packer.md), [B9d](B9d-browser-verifier.md): what is under test.

## Scope

**In scope:** a small record builder for tests; the cases below, each with an expected outcome; the referee run for released files, with and without the content security policy; a recorded Chrome version.

**Out of scope:** generated trees and seeded fuzzing ([B9f](../ready/B9f-hostile-generated-trees.md)); any case that needs CSS rewriting or SVG (the serializer drops both, so those cases check only that nothing of them is released); real pages.

## Target files

| File | Change |
|---|---|
| `packages/harness/test/hostile-build.ts` | (new) helpers: `el(name, attributes, ...children)`, `text`, `frameOf`, `records(...)` that return `CaptureItem[]` |
| `packages/harness/test/hostile-cases.ts` | (new) the table of cases |
| `packages/harness/test/hostile-bad-files.ts` | (new) the planted bad files, as bytes with their intended trees |
| `packages/harness/test/hostile.test.ts` | (new) runs the table |
| `packages/harness/fixtures/` | no change |

## What a case is

```ts
interface HostileCase {
  name: string
  items: () => CaptureItem[]        // records the packer receives
  expect: 'released' | 'rejected'    // rejected: PackmeinError UNSAFE_OUTPUT from the verifier
  absent?: RegExp[]                  // patterns that must not occur in the released bytes
}
```

The pipeline for each case: open one `ChromeSession` per topic group (B9d), then `pack(items, { verify: chromeVerify(session), sink, route: 'test', version: '0' })`. For `released` cases the bytes go to a temp file and `checkOffline(file)` must return `[]`. The same bytes with the policy `meta` removed (a string replace of that one tag) are checked again, so the policy cannot hide a fault (E2 did the same).

## The cases

Group the cases by E2's topics. Counts are minimums; recover the exact list from `cases.js` and keep its names.

| Topic | Cases | Expected |
|---|---|---|
| Invalid nesting that HTML cannot express: `p` in `div`, `a` in `a`, `form` in `form`, `table` with `div`, `li` in `li`, `button` in `button`, `h1` in `h2`, `p` in `table`, `body` in `div`, `tr` in `div` (10 cases; E2's `nest-text-in-html` is marked `null` in `cases.js`, and the 11th reject in E2's prose is the `srcdoc` case below) | 10 | `rejected` |
| Stray text directly inside `html` | 1 | `rejected` (B9a writes it) |
| `xmp`, `noembed`, `noframes`, `iframe` text, `plaintext`, `noscript` (text, attribute and style forms), `textarea` and `title` with a closing tag in the text | 12 | `released`, tag absent (`absent`) |
| Text that holds `</script>`, `<!--`, `-->`, `--!>`, `<![CDATA[`; comment-breakout strings as text | 6 | `released`, text escaped |
| Page `template` (content, light child, `shadowrootmode="closed"` attribute) | 3 | `released`, template and attribute absent |
| Newlines in `pre`, `textarea`, `listing`; CR, NUL, lone surrogates in text and attribute values | 2 | `released`; tree and file agree |
| HTML-namespace `svg`, `math`, `image`, `mglyph`, `malignmark` | 5 | `released`, element absent |
| Attribute names by case (`ONERROR`, `OnLoad`, `onclick`), prefixed names (`xlink:href`, `zz:href`), a name with a quote | 4 | `released`, attribute absent |
| Nested `srcdoc` frames: an inner document with invalid nesting; an inner handler written as text; fragment links | 4 | one `rejected`, others `released` |
| Declarative shadow roots: open, nested, a closed one in the records | 3 | `released`; closed written open |
| Form clobbering: elements named `id`, `name`, `attributes`, `children`, `nodeType` inside a `form` (this tests the walker's saved getters in [B10](../ready/B10-page-walker-and-bundle.md); here the records hold them as plain attributes) | 2 | `released`, form intact |
| `style` elements split by a closing tag, `<!--<script>*/</style><script>`, adopted sheets, `@import`, `url()` with escapes, `image-set`, `var()` | 8 | `released`; the bytes hold no `<style`, ` style=`, `url(` or `@import` (the policy meta contains `style-src`, so the bare word is not searched) |

**The planted bad files (14).** Each is a byte string that a serializer never writes. It goes to `chromeVerify(session)` with its own intended tree, written by hand as what a correct serializer would have meant (the same document without the fault), and must be `rejected`. A shared "clean" tree would make every file fail trivially. Recover them from `run.mjs` and `cases.js` of E2. They must include the `<select><div><img onerror>` case, the closed declarative shadow root with a handler, a `preconnect` link, an SVG `set` animation and the `<textarea><a x="</textarea><select><img src=x onerror=1></select>">` string. If fewer than 14 can be recovered, record how many and why.

**The three review inputs** from E2 ("Review passed inputs that made requests or ran code"): SVG `style` text split by a tag inside `<select>`, also inside `iframe srcdoc`; SVG `mask` and `cursor` attributes with remote `url()` inside `<select>`; a file declaring ISO-2022-JP with escape bytes in attributes. Each is **raw bytes** sent to `chromeVerify` with the intended tree of the clean document it would have been had the hostile part been absent (a body with one `div` and the text of the case). All `rejected` (`mismatch`, `violation` or `encoding`); the third is also loaded in Chrome to show the handler that it ran.

**The four `parse5` and Chrome differences** (the table in "`parse5` and Chrome disagree"). Each is **raw bytes**, because the serializer cannot write them (B9a drops page `template`s, and records cannot express `select` content the serializer would keep). Give each two verdicts: with an intended tree that omits the markup Chrome keeps, `mismatch`; with one that lists it as written, `violation` for the first two (`onerror`, `javascript:`) and, for the last two, `mismatch` or pass as Chrome 158 decides (record which). Keep them as regression fixtures (E2 verifier rule 7) and record the Chrome version.

**E4's two bypass inputs**, as page content and as raw bytes:

- As page content: an iframe whose attribute value is `<a=;base64,A/onmouseover=x()>hi` with 300 letters `A`, and an element `<a=;base64,A/onclick=x()>hi</a=><p><b title=";base64,A">1</p>2` written as text. `released`, with the string in the output only as escaped text or attribute value; `checkOffline` clean. This is the test of B9c's scheme.
- As raw bytes, the E4 skeletons themselves (a real handler after a 300-letter run), with an intended tree that omits the handler: `rejected` (`mismatch` or `violation`).

## Steps

- [ ] Write `hostile-build.ts` (at most 80 lines).
- [ ] Recover the case list from `spike/e2-hostile-round-trip` and write `hostile-cases.ts`, splitting the file by topic if it passes 400 lines (the Biome limit is 800 per file, 100 per function).
- [ ] Write the bad files and the review, difference and E4 inputs.
- [ ] Write `hostile.test.ts`: one `test()` per topic, with the case name in every assertion message.
- [ ] Record the Chrome version, the wall time and the case count in the pull request.

## Edge cases (must be covered)

| Input | Expected |
|---|---|
| The E8 token attacks (D20, design A; 28: deleted, doubled, moved into `alt`, text, comment, attribute name, element name, `style`, `href`, a bare `src`; swapped; retyped; extended; unknown), and the 13 forged-by-page-text cases | the token attacks `rejected`; of the forged cases the split-prefix ones are `rejected` under a fixed prefix, the rest released and inert |
| The E8 poisoned-serializer cases (a resource of type `text/html` on `iframe src` and `object data`, `embed src` with `image/svg+xml`, `img src` with `text/html`), with the strict scan | `rejected`; with the lax scan the first two are released and run code, so keep one as the case that proves the scan |
| SVG and HTML bytes labelled with each allowed media type, on `img`, `video`, `audio`, `source` and `video poster` (E8) | `released`; no request, no script |
| A case marked `rejected` that Chrome and the serializer agree on | The test fails: a rejected case must be rejected by the verifier, so a serializer fix that removes the nesting changes the case to `released` in the same change |
| A released file with the policy removed that loads a remote resource or runs a handler | `checkOffline` returns findings; the test fails |
| An empty `items()` list | `INVALID_INPUT` from `pack` (no frame); not counted as a hostile case |
| Chrome is missing | The test fails, never skips (as the other browser tests) |
| Bun | The suite is skipped by `BROWSER_TEST`, as the others |

## Acceptance criteria

Every `released` case yields a file for which `checkOffline` returns `[]` with and without the policy. Every `rejected` case, bad file and difference case throws `UNSAFE_OUTPUT`. Nothing is written to the sink in a rejected case. The count of cases per topic is at least the one in the table.

## Tests

This todo is tests. Run time matters: record it. If the suite adds more than five minutes to `make test`, move the file-load referee to the cases marked `released` in the first column of each topic and say so in the pull request.

## Verification

```sh
node --test packages/harness/test/hostile.test.ts
make ci
```

## Docs to update

`docs/agents/commands.md` (the new test's cost), the plan's section 9.2, and a short dated note in `docs/research/capture-engine/hostile-round-trip.md` only if a case disagrees with the research page.

## Risks and open questions

- **A failing E4 case means B9c's design is wrong.** Stop, record it in the Implementation Record, and return to the owner: the fallback is whole-output verification up to a cap.
- **Case recovery.** The spike branch is not merged and may disappear. Copy the case names into the todo's Implementation Record, so the list survives.
- **Referee limits.** E2 says a random test cannot show that no other bypass exists, and one Chrome build compared with itself proves little about other builds. Firefox and WebKit are not run here.
- **Style cases are weak.** With all CSS dropped they pass by absence. The owner decided to drop CSS with a loss until the styles todo (D24). They become real when the CSS rewriting lands (row 11); this todo's `style` rows then change from "absent" to "neutralized".
- **Decided: see D30** (`tr` in a table-part case stays refused). **Nesting cases change expectation when B9g lands (D21).** The ten invalid-nesting cases are `rejected` while B9a refuses. The owner accepted repair of three classes (see the [E9 results](../../research/capture-engine/nesting-repair.md)). [B9g](../done/B9g-nesting-repair.md) then makes the `p` with a block, `a` in `a`, `form` in `form`, `li` in `li`, `button` in `button` and `h1` in `h2` cases `released` with a `nesting-repaired` loss and an exact tree match. `table` with `div`, `p` in `table` and `body` in `div` stay `rejected`. `tr` in `div` depends on a B9g open question. The nested `srcdoc` case with invalid nesting follows the same rule as its class. B9g changes the expectations in its own pull request if this todo is done by then; if B9g lands first, write the post-B9g expectations from the start. Keep the cases and their names either way.

## Definition of done

- [x] Claimed: first commit moved this file `ready/` -> `ongoing/`
- [x] Follows the applicable guidelines
- [x] Both `/code-review` rounds run per `AGENTS.md`; findings and fixes in commit messages
- [x] `/write-readable-code` run if code changed; findings fixed or explained, listed in commit messages
- [x] Prose drafted with `/writing` and reviewed with `/writing-review`
- [x] `make check` and `make test` green
- [x] Moved `ongoing/` -> `done/` in the last work commit; plan updated; Implementation Record added

## Implementation Record (2026-12-05)

### What was built

- Test code only, in `packages/harness/test/`, plus one product fix. `hostile-build.ts` turns nested pieces into the records a route would capture. `hostile-run.ts` runs `pack` with a Chrome verifier and keeps the skeleton of any case. `hostile-cases*.ts` hold 107 page cases, `hostile-bad-files.ts` the 17 planted files, 7 review inputs and 4 `parse5` differences, and `hostile-tamper.ts` the token attacks (28 of E8, 3 added after review, 4 `srcdoc` attacks), 6 E4 skeletons and 5 poisoned-serializer files. `hostile.test.ts` runs them in one sealed Chrome.
- Every page case names the layer that stops it: verifier (13), token check (5), serializer with a named loss (52), or escaping, where the text stays but is inert (37). A released file is opened offline with the policy and again with the policy tag removed, and a case that is not labelled serializer must show exactly the losses it declares. A case therefore cannot pass because the serializer dropped its input unnoticed.
- Product fix in `packages/browser/src/parse-tree.ts` (own commit, own test). A `form` with a control named `attributes` made `parseTree` read that control instead of the form's attributes, so `<form onclick=...>` passed as a form with none. Controls named `nodeType`, `childNodes`, `localName` or `namespaceURI` made it refuse clean pages. `parseTree` now reads every DOM property through the prototype getter. The test in `verify-browser.test.ts` failed before the fix.
- Chrome 158.0.8127.108, the same build as B9d. No changeset: harness and the private browser package only (D23).

### Case list for E2 (kept here in case the spike branch goes)

Topics and counts are the `MINIMUM_PER_TOPIC` table in `hostile.test.ts`: invalid nesting 11, markup breakouts 12, text and comment breakouts 6, templates 3, file text 2, foreign elements 10, attribute names 4, frames 4, shadow roots 3, form clobbering 2, style 8. Names are in `hostile-cases*.ts`.

### Deviations from the todo

- **The scan is B9d's, not the todo's wording.** Fragments pass only on `usemap` and `href`, any `style` attribute and any foreign element is a violation. The cases test that behaviour.
- **Nesting follows B9g, which merged first.** `nest-p-div`, `nest-a-a`, `nest-form-form`, `nest-li-li`, `nest-button-button`, `nest-heading`, the `srcdoc` case, and `nest-p-table` are `released` with one `nesting-repaired` loss (layer `repair`); only the last verdict must be ok. `nest-p-table` differs from the todo's prediction (`rejected`): the loop settles it. `nest-table-div`, `nest-body-in-div`, `nest-tr-in-div` and the stray text in `html` stay `rejected` with `mismatch`.
- **Frame depth.** Decided: see D31 (the scan now accepts 8 frames; the test below was changed to expect no finding). The packer releases an image 8 frames below the top, but the offline check reports `nested too deeply` for it. A separate test pins that, and the image-in-frame case uses 7 levels. That test first asserted that the image was never written; it was changed to the observed behaviour (released, no loss, flagged by the scan) because the first assertion was false at 8 frames. This is a weakening of the claim, not of a guard, and it is an owner question below. This is a mismatch between the verifier's depth limit and the scan's; it is an owner question.
- **ISO-2022-JP input.** The todo asks to show the handler running. With the escape bytes E2 used, rewritten as the serializer writes them (`&quot;`), Chrome 158 runs nothing, because `onmouseover` needs an event the offline check never sends. The case is refused as `mismatch` and no claim is made that it runs. The two poisoned `iframe` cases do run code and prove the scan.
- **Referee.** A released file is checked with the policy, with the policy tag removed (no findings at all), and with the policy and every empty `sandbox` removed (no finding that Chrome itself raised; the static scan flags every unsandboxed frame, so it is not counted). Reviewers asked whether the final patterns weaken any case: `absent` patterns `/<img src=x/` never matched the payload (`IMG` is `<img src="http://hostile.invalid/...`), and `/<img src="http/` does; the unquoted-attribute attack with a space is a new case beside the slash variant, which stays.
- **Style rows** are `serializer` cases with the `style-dropped` loss (D24), so they test absence only, as the todo says.
- **Form clobbering** found the bug above, so these cases are `released` and the real proof is the harness test.
- **Case labels.** Some todo cases pass only because the serializer drops them (`iframe` text, `textarea` and `title` children, foreign elements, page heads); each is labelled `serializer` with its loss.
- **Not ported** (found by the second review, left for B9f or a follow-up): the E2 spike cases `math-form-mglyph`, `svg-foreign-img`, `svg-integration`, `svg-style-in-html`, `shadow-template-bad-host`, `select-content`, `select-customizable` and `select-style` (some are covered in other forms by the foreign, shadow and difference cases); `comment-breakout`, `unknown-namespace` and `css-insertrule`, which records cannot express; the E8 cases that send `text/html` on `iframe src` and `object data`, or `image/svg+xml` on `embed src`, through `pack` (the serializer's slot rules refuse them earlier, tested with `image/png`; the poisoned bytes go to the verifier raw); a raw input refused as `depth`; and a 300,000-byte resource over several chunks (B9c's tests cover chunking). The `parse5` difference cases build the `parse5`-side tree by emptying each `select`, which approximates what `parse5` keeps.
- **Browser load.** `FILE_LOADS_AT_ONCE` is 2 and the session limit 30 minutes. On a loaded machine the file takes about six minutes (341 s measured at load average 100); `commands.md` says so.

### Owner questions

1. Decided: see D31 (the scan's limit is now `DEFAULT_FRAME_DEPTH + 1`; the scan counted a `data:` address as one more level than the packer counts a frame): should the offline check's depth limit and the verifier's agree (an image 8 frames down is released and then flagged)?
2. Decided: see D28 (keep it strict; the plan wording is updated). B9d's scan is stricter than the plan's text (fragments, `style` attributes, foreign elements). Keep it, and update the plan wording?
3. The slowest test file is the hostile file; move it to a nightly target if `make test` time matters?
