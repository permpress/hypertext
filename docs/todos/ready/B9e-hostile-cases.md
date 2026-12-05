# B9e: Run E2's hand-written hostile cases through serializer, packer and verifier

| Field | Value |
|---|---|
| ID | `B9e` |
| Status | `ready` |
| Plan | [packmein v1](../../plans/packmein-v1.md), sections 5.2, 5.7, 7.1 and 9.2 (row 9), decision D16 |
| Depends on | B9c, B9d |
| ADRs | [0005](../../decisions/0005-verify-saved-files-in-a-browser.md) |
| Branch | `test/b9e-hostile-cases` |
| PR title | `test(harness): run the hostile cases of E2 through the packer and a browser verifier` |
| Size | M (planned 350 to 400 lines; the cases are data, kept in separate files so no function passes 100 lines) |
| PR | — |

## Goal

Prove, in a real Chrome, that the packer releases nothing active and rejects what the verifier cannot match. Each hand-written case from E2 runs as records through `pack`, with `verifyBytes`' browser parse as the verifier. Each file that is released is opened offline and must show no script, request or connection. This is the proof the plan's row 9 asks for ("Hostile cases from E2").

## Context

- [E2 result](../../research/capture-engine/hostile-round-trip.md): the 72 hand-written cases (list by topic), the 14 planted bad files, the three review inputs that passed a tokenizer check, the table of `parse5` and Chrome differences, and "Verifier rules" 1 to 5.
- E2's code is on branch `spike/e2-hostile-round-trip` (commit `e3bd190`), file `spikes/hostile-round-trip/src/cases.js` (96 lines, cases built by script inside a live document, each marked `reject` or `neutralise`) and `run.mjs`. It is never merged and ours; read it for the case list and write the cases afresh as records.
- [E4 result](../../research/capture-engine/large-page-memory.md), "Review found two ways to slip a live handler past the elided check": two inputs that B9c's placeholder scheme must survive.
- `packages/harness/src/open-offline.ts` (`checkOffline`) and [B4c](../done/B4c-browser-scripts-secrets.md): the offline check with its scan, policy messages, sinkhole and script reports. This is the referee.
- [B9c](../done/B9c-spooling-packer.md), [B9d](../done/B9d-browser-verifier.md): what is under test.

## Scope

**In scope:** a small record builder for tests; the cases below, each with an expected outcome; the referee run for released files, with and without the content security policy; a recorded Chrome version.

**Out of scope:** generated trees and seeded fuzzing ([B9f](B9f-hostile-generated-trees.md)); any case that needs CSS rewriting or SVG (the serializer drops both, so those cases check only that nothing of them is released); real pages.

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
| Form clobbering: elements named `id`, `name`, `attributes`, `children`, `nodeType` inside a `form` (this tests the walker's saved getters in [B10](B10-page-walker-and-bundle.md); here the records hold them as plain attributes) | 2 | `released`, form intact |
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
- **Nesting cases change expectation when B9g lands (D21).** The ten invalid-nesting cases are `rejected` while B9a refuses. The owner accepted repair of three classes (see the [E9 results](../../research/capture-engine/nesting-repair.md)). [B9g](../done/B9g-nesting-repair.md) then makes the `p` with a block, `a` in `a`, `form` in `form`, `li` in `li`, `button` in `button` and `h1` in `h2` cases `released` with a `nesting-repaired` loss and an exact tree match. `table` with `div`, `p` in `table` and `body` in `div` stay `rejected`. `tr` in `div` depends on a B9g open question. The nested `srcdoc` case with invalid nesting follows the same rule as its class. B9g changes the expectations in its own pull request if this todo is done by then; if B9g lands first, write the post-B9g expectations from the start. Keep the cases and their names either way.

## Definition of done

- [ ] Claimed: first commit moved this file `ready/` -> `ongoing/`
- [ ] Follows the applicable guidelines
- [ ] Both `/code-review` rounds run per `AGENTS.md`; findings and fixes in commit messages
- [ ] `/write-readable-code` run if code changed; findings fixed or explained, listed in commit messages
- [ ] Prose drafted with `/writing` and reviewed with `/writing-review`
- [ ] `make check` and `make test` green
- [ ] Moved `ongoing/` -> `done/` in the last work commit; plan updated; Implementation Record added
