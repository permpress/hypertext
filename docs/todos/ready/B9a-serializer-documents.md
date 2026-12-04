# B9a: Serialize one frame of records into a document and the tree it must parse to

| Field | Value |
|---|---|
| ID | `B9a` |
| Status | `ready` |
| Plan | [packmein v1](../../plans/packmein-v1.md), sections 5.2, 5.6, 5.7 and 9.2 (row 9), decision D16 |
| Depends on | B8 |
| ADRs | [0004](../../decisions/0004-split-packages-under-packmein-scope.md) |
| Branch | `feat/b9a-serializer-documents` |
| PR title | `feat(core): serialize a frame of records and record the tree it must parse to` |
| Size | M (planned 350 to 400 lines, tests included; shadow roots and frames are in B9b to stay under 400) |
| PR | — |

## Goal

Turn the records of one frame into the skeleton of an HTML document that follows the stricter rules of E1 and E2, and into the tree that a correct parser must read from it. Binary data stays out: each resource use becomes a unique token inside a `data:` address, which [B9c](B9c-spooling-packer.md) replaces while writing.

## Why row 9 is six pull requests

Row 9 of plan section 9.2 holds a serializer, a spooling packer, a browser verifier and E2's hostile test set. Together that is well over 1,500 lines, and the E2 table alone has 15 rules. The split: B9a documents, elements, text and attributes; [B9b](B9b-serializer-shadow-and-frames.md) shadow roots and frames; [B9c](B9c-spooling-packer.md) the packer; [B9d](B9d-browser-verifier.md) the verifier and the new browser package; [B9e](B9e-hostile-cases.md) the hand-written hostile cases; [B9f](B9f-hostile-generated-trees.md) generated trees.

## Context

- [E2 result](../../research/capture-engine/hostile-round-trip.md), "Serializer rules": the table this todo implements. "The tightened serializer released nothing active" shows what it must achieve.
- [E1 result](../../research/capture-engine/offline-output.md): the content security policy that was tested, the `x-dns-prefetch-control` tag, and "Keep the output form and tighten the rules".
- Plan section 5.7: the output rules, and section 5.6: the policy in every file and the secrets rule.
- [E4](../../research/capture-engine/large-page-memory.md), "The record format and verifier should change before the core fixes them", items 2, 3 and 9: base64 only as `;base64,`, written while encoding, and markup-bearing data checked before it is encoded.
- [B8](B8-record-and-report-types.md): the record types this todo reads.

## Scope

**In scope:** the document scaffold; elements and text of the HTML namespace; attribute rules; resource tokens for `img`, `video`, `audio` and `source`; the tree type and the `Verifier` type that B9c and B9d share.

**Out of scope:** shadow roots, iframes and fragment links inside frames ([B9b](B9b-serializer-shadow-and-frames.md)); writing bytes ([B9c](B9c-spooling-packer.md)); checking the output ([B9d](B9d-browser-verifier.md)); any CSS: stylesheet records, `style` elements and `style` attributes are dropped with a loss until the first todo of row 11 writes the token-level rewriting that E2 requires; SVG and MathML content, dropped with a loss (no plan row owns it, see the open questions); form state.

## Target files

| File | Change |
|---|---|
| `packages/core/src/tree.ts` | (new) `TreeElement`, `TreeNode`, `TreeDocument`, `VerifyResult`, `Verifier` |
| `packages/core/src/bytes.ts` | (new) `encodeUtf8` |
| `packages/core/src/serialize.ts` | (new) `serializeFrame`, `chooseTokenPrefix` |
| `packages/core/src/rules.ts` | (new) the name and attribute lists the serializer applies |
| `packages/core/src/index.ts` | re-export the names below |
| `packages/core/test/serialize.test.ts`, `rules.test.ts`, `bytes.test.ts` | (new) |
| `packages/core/package.json` | no change; no dependency is needed yet |

## The exported names

Shapes are proposals.

```ts
// tree.ts: what a parser must read, and what the serializer intends
export interface TreeElement {
  namespace: 'html' | 'svg' | 'math'
  name: string
  attributes: [name: string, value: string][]   // in source order
  children: TreeNode[]
  content?: TreeNode[]                           // children of a `template`
  srcdoc?: TreeDocument                          // an iframe's srcdoc, parsed as its own document
}
export interface TreeComment { comment: string } // the serializer writes none; a parser may read some
export type TreeNode = TreeElement | string | TreeComment
export interface TreeDocument {
  doctypeName: string | null
  compatMode: 'standards' | 'quirks'
  extra: TreeNode[]                              // anything beside the root element; must be empty
  root: TreeElement
}
export type VerifyFailure = 'encoding' | 'mismatch' | 'violation' | 'closed-shadow-root' | 'depth'
export type VerifyResult = { ok: true } | { ok: false; reason: VerifyFailure; path: string; detail: string }
export type Verifier = (bytes: Uint8Array, intended: TreeDocument) => Promise<VerifyResult>

// bytes.ts
export function encodeUtf8(text: string): Uint8Array   // lone surrogates become U+FFFD

// serialize.ts
export interface ResourceUse { handle: ResourceHandle; token: string; mediaType: string }
export interface SerializedFrame { html: string; tree: TreeDocument; losses: Loss[]; uses: ResourceUse[] }
export interface SerializeContext {
  resources: ReadonlyMap<ResourceHandle, ResourceRecord>
  tokenPrefix: string
  nextToken: () => string     // one counter for the whole capture, so tokens are unique across frames
}
export function serializeFrame(frame: FrameRecord, ops: readonly NodeOp[], context: SerializeContext): SerializedFrame
export function chooseTokenPrefix(strings: Iterable<string>, randomHex: (bytes: number) => string): string
```

A token is `tokenPrefix` plus the counter in base 36, padded to 8 characters, so no token is a prefix of another. The strings are every attribute value, text and element name of the capture.

**Prefix choice (changed after E8, if the owner picks A).** `chooseTokenPrefix` as first drafted started at `pmtoken` and appended `x` until no string of the page contained it. E8 showed that this does not stop a page from forging the prefix: text split by an element that the serializer drops (`pmtok`, a `script`, `en00000000`) is joined in the output, and the check looked at each string alone. Step 4 of B9c failed closed on it, which lets a page break its own capture. Use a random nonce instead: `pm` plus 32 hex characters from a `randomHex` function in `SerializeContext` (default `crypto.getRandomValues`; tests pass a fixed one), re-drawn if any string contains it. A page cannot guess it, and B9c's step 4 stays as the second check.

## Output rules

The scaffold is `<!doctype html><html` then `lang` and `dir` if present and short, `><head><meta charset="utf-8">`, the policy meta, the prefetch meta, the page's own head children that pass the rules, `</head><body` plus body attributes `>`, the body children, `</body></html>`. The policy is the one E1 tested, verbatim: `default-src 'none'; img-src data:; media-src data:; font-src data:; style-src 'unsafe-inline' data:; frame-src 'self' data:; base-uri 'none'; form-action 'none'`. The prefetch meta is `<meta http-equiv="x-dns-prefetch-control" content="off">`.

| Rule (E2 table or plan 5.7) | What the serializer does |
|---|---|
| Always produce `head` and `body`, charset and policy first | Scaffold above. A frame whose root is not `html` fails with `INVALID_INPUT`. A missing `head` or `body` is written empty. Children of `html` other than `head` and `body`: whitespace-only text is dropped without a loss; any other text or element is written inside `html` after `</body>`, so the verifier rejects it (E2: stray text in `html`). |
| Charset must be read by the browser as written | `lang` over 64 characters and `dir` over 4 are dropped, so `<meta charset>` sits in the first 1,024 bytes, where a file load looks for it. Any `meta` with `charset` in the page is dropped **without a loss**, because the scaffold replaces it; a `meta` with `http-equiv` is dropped with `element-dropped`. |
| Drop `script`, `noscript`, `noembed`, `noframes` | Element and subtree dropped; loss `element-dropped`. |
| Turn `plaintext` and `xmp` into `pre`; no `iframe` text | Renamed; an `iframe` keeps no text children (B9b writes the element). |
| Drop `link`, `base`, refresh `meta`, animation elements | Dropped, with `element-dropped`. Also dropped, as a proposal beyond E2: `object`, `embed`, `applet`, `param`, `template` (a page's own template), `style`. |
| Reject HTML-namespace `svg`, `math`, `image`, `mglyph`, `malignmark` | Element and subtree dropped (the parser would read these names as foreign content). |
| SVG and MathML only from a list | Foreign-namespace elements are dropped with `foreign-content-dropped` in this todo. |
| Attribute names by case | An attribute name in the HTML namespace must match `^[a-z][a-z0-9_.-]*$`; others are dropped, so every prefixed name (`xlink:href`, `xml:lang`, `zz:href`) goes. `on*` is dropped in any letter case. |
| Element names | An HTML element name must match `^[a-z][a-z0-9-]*$`; others (`SCRIPT`) are dropped with their subtree. |
| Strip `shadowrootmode` and related attributes | Every attribute whose name starts with `shadowroot` is dropped from page elements. `attributionsrc` is dropped too (the repo's static scan, `packages/harness/src/scan.ts`, flags both). |
| Loaded resources only as `data:`, a fragment or `about:srcdoc#id` | A `{ resource }` value on `img src`, `video src`, `video poster`, `audio src`, `source src` becomes `data:<mediaType>;base64,<token>`. A string value on `src`, `poster`, `data`, `background`, `action`, `formaction`, `ping`, `srcset`, `imagesrcset`, `cite`, `usemap`, `manifest`, `longdesc` and `codebase` is dropped (`reference-dropped`). A `{ resource }` value on any other attribute is dropped with `reference-dropped` too. |
| Ordinary link addresses stay | `href` on `a` and `area` stays when it starts with `#`, or when its scheme is `http`, `https`, `mailto` or `tel`. Scheme algorithm (core has no `URL`): remove tab, newline and carriage return anywhere and leading C0 controls and spaces, lowercase, and take the text before the first `:` if it matches `^[a-z][a-z0-9+.-]*$`. So `java\tscript:1`, `JaVaScRiPt:1` and ` data:` are judged by their cleaned scheme. An address with no scheme (relative) is dropped: the walker records the resolved address instead ([B10](B10-page-walker-and-bundle.md)). `about:` from a page is dropped; only B9b writes `about:srcdoc#id`. |
| `style` attribute and `style` element | Dropped with `style-dropped`, once per frame. Stylesheet records are ignored with the same loss. |
| Form state | State records are ignored, with `state-dropped`, once per frame. |
| Replace lone surrogates and NUL; CR as a reference; extra newline in `pre`, `textarea`, `listing` | Text and attribute values get U+FFFD for each lone surrogate and NUL; `\r` becomes `&#13;`; a text that starts with `\n` inside those three gets one more `\n`. The tree holds the text without the extra newline. |
| Escaping | Text: `&`, `<`, `>`. Attributes are double-quoted: `&`, `"`, `<`, `>`. |
| Merge adjacent text | The tree holds one string for adjacent text operations, as a parser reads them. |
| Nesting HTML cannot express | Written as recorded and **not repaired** (E2 behaviour). The verifier then rejects the capture. **This deviates from D16**, which the owner accepted as "repair inexpressible nesting with a reported loss"; see the open questions. |

Allowed media types for a resource use (proposal): `image/png`, `image/jpeg`, `image/gif`, `image/webp`, `image/avif`, `audio/mpeg`, `audio/ogg`, `audio/wav`, `video/mp4`, `video/webm`. Any other type, `image/svg+xml` and every markup-bearing type included (E4 item 9), drops the attribute with loss `media-type-refused`. A resource whose status is not `loaded` drops it with `resource-unreadable`.

Losses: one `Loss` per code per frame, with `detail` listing the names and counts (at most 20 names, then "and N more").

## Steps

- [ ] Write `tree.ts` and `bytes.ts` (`encodeUtf8` by hand: core has no `TextEncoder`).
- [ ] Write the lists of `rules.ts` as `ReadonlySet`s with a comment per set naming its E2 row.
- [ ] Write `serializeFrame`: build the element tree from the operations, then write it and the `TreeDocument` in one walk, so the string and the tree cannot disagree.
- [ ] Write `chooseTokenPrefix` and the token counter.
- [ ] Write the tests. Expected output strings are literals in the test. A child frame whose root is not `html` is not a B9a concern (B9b).
- [ ] Append the loss codes this todo creates (`element-dropped`, `attribute-dropped`, `reference-dropped`, `style-dropped`, `state-dropped`, `foreign-content-dropped`, `media-type-refused`, `invalid-nesting-dropped`, `resource-unreadable` already present) to `LOSS_CODES` in `report.ts`.
- [ ] Re-export the names from `index.ts`; run `pnpm exec knip`.

## Edge cases (must be covered)

| Input | Expected |
|---|---|
| The text fixture's records (title, `h1`, two paragraphs, a list, a hidden paragraph) | Exact `html` string, and a tree equal to what `JSON` of the same structure gives; one `lang="en"` |
| `<p>` containing text `a<b&c` | `a&lt;b&amp;c` in the string, `a<b&c` in the tree |
| `pre` with text `\n\nx` | String has `<pre>\n\n\nx</pre>`; tree text is `\n\nx` |
| Text with a lone surrogate, NUL and `\r\n` | `�`, `�`, `&#13;\n` |
| `ONERROR`, `onclick`, `OnLoad` attributes | All dropped; one `attribute-dropped` loss |
| An attribute named `a"b` or `1x` | Dropped |
| `script`, `noscript`, `xmp` with `</xmp><img src=x onerror=1>` text, `plaintext`, `noembed`, `noframes` | No tag of the dropped names in `html`; `xmp` and `plaintext` become `pre` with escaped text |
| An element named `svg`, `math`, `image`, `mglyph` in the HTML namespace | Dropped with its subtree |
| An element in the `svg` namespace | Dropped; `foreign-content-dropped` |
| `a href="javascript:1"`, `data:`, `file:`, `blob:`, `vbscript:` | `href` dropped |
| `a href="#x"`, `https://example.com/`, `mailto:a@b.c` | Kept as written |
| `img src="http://remote/x.png"` as a string | `src` dropped; `reference-dropped` |
| `img src` as `{ resource: 'r1' }` with media type `image/png`, status loaded | `src="data:image/png;base64,<token>"`; one `ResourceUse` |
| The same handle used by two `img` elements | Two uses, two different tokens |
| Media type `image/svg+xml`, `text/html`, or none | Attribute dropped; `media-type-refused` |
| Resource with status `failed` | Attribute dropped; `resource-unreadable` |
| A page string that contains the drawn prefix (a test supplies it) | `chooseTokenPrefix` draws again |
| Text `pmtok`, a dropped `script`, then text `en00000000`, with the default-style prefix `pmtoken` forced by the test (E8) | The output holds the prefix twice, so B9c's step 4 fails closed; with a nonce, no collision |
| `lang` of 200 characters | `lang` dropped; the charset meta starts before byte 1,024 of the output |
| `meta http-equiv="refresh"`, `meta charset="iso-2022-jp"`, `base`, `link rel=stylesheet` in the page head | None in the output |
| `style` element, `style` attribute, a stylesheet record, a state record | Nothing written; `style-dropped` and `state-dropped`, once each |
| `title` or `textarea` with an element child | Child not written; loss `invalid-nesting-dropped` (text-only elements, so no tree can match) |
| An attribute `xlink:href` or `zz:href`; an element `SCRIPT` | Dropped |
| `a href="java\tscript:1"`, `" JAVASCRIPT:1"`, `about:srcdoc#t`, `other.html` | Dropped |
| Whitespace-only text between `head` and `body` in the records, and a `meta charset="utf-8"` in the page head | Dropped with no loss; the text fixture reports `losses: []` |
| Text `x` directly inside `html` | Written; B9d's verifier rejects it |
| `p` containing `div` | Written as recorded; B9d's verifier rejects it |
| Root element named `div` | `PackmeinError` with `INVALID_INPUT` |
| 2,000 seeded random operation lists | The returned `tree` holds no `script` or `style` element, no attribute starting `on`, and no `href` with a scheme outside the allowed four (checked on the tree, not by searching the string, because escaped text may contain such characters) |

## Acceptance criteria

`serializeFrame` of records written by hand for the text fixture produces a literal expected string that shows the same visible text as `packages/harness/fixtures/text/saved.html` (the string differs from that file: ours adds the prefetch tag and keeps the hidden paragraph with its `hidden` attribute). [B10](B10-page-walker-and-bundle.md) later proves the same through Chrome. Every table row above has a test. No name is exported without being re-exported by `index.ts`.

## Tests

`node:test` on Node and Bun; no browser. At least 35 cases: one per edge case and one per set in `rules.ts` (each member of each set is covered by a loop). The proof that the string parses to the tree comes from [B9d](B9d-browser-verifier.md) and [B9e](B9e-hostile-cases.md), which need Chrome.

## Verification

```sh
pnpm exec knip
make ci
```

## Docs to update

The plan, section 9.2 (row 9 links); `packages/core/README.md` (name the serializer once it is exported).

## Risks and open questions

- **The owner's A or B choice in [B9c](B9c-spooling-packer.md) comes before this todo.** Recommended A, awaiting owner (E8 results). Under B (verify the full encoded bytes) the intended tree must hold real base64, or a length and SHA-256 for a large value, so `ResourceUse`, tokens and `chooseTokenPrefix` change here and in B9b, B9c and B9d.
- **Deviation from D16.** D16 says to repair nesting that HTML cannot express and report a loss; the alternative the owner turned down was refusing such pages. This todo refuses them (the verifier rejects), because no repair was ever tested. The owner must sign off, or a repair todo must come before B10. Which repair suits `p` containing `div` needs an experiment in Chrome.
  - **E9 result: recommended, awaiting owner.** [E9](../done/E9-nesting-repair.md) ran that experiment (see the [results](../../research/capture-engine/nesting-repair.md)). Our reading: repair three classes and refuse the rest. The classes are a `p` closed by a block (split the `p`), a table part missing or misplaced (wrap it in the `tbody`, `tr` or `td` the parser expects), and the same element inside itself or `li`, `dd`, `dt`, `option`, `rt` closing each other (split the parent around the inner node, or turn it into a `span`). Each repair is followed by a serialize, parse and exact-match check, up to a step limit the owner or a later todo sets (E9 used 120 and saw up to 30 for recipes). The repair needs a parser to find the node, which this todo lacks, so **this todo stays as drafted and refuses**; the repair belongs in a later todo after [B9d](B9d-browser-verifier.md). If the owner accepts, B9a changes only the sentence "not repaired" in its table row and in this question. Loss codes proposed: `nesting-repaired` (kept content) and the existing `invalid-nesting-dropped` (removed content).
- **Link addresses.** Plan 5.6 says credentials and known token parameters are removed from retained links. No todo of row 9 or 10 does it; a link such as `https://user:pw@host/?token=x` is kept. Propose a todo for it in row 11.
- **Dropping style is a decision.** E2 says to scan CSS by tokens and neutralize `@import`, remote strings and `var()` or `attr()` inside image functions, and to leave no `<` in style text. That needs `css-tree` and its own cases, and the plan files it under "Styles" (row 11). This todo drops all CSS so that the first file is safe without it. A file with styles is `partial` until then. Question for the owner: accept that, or add a todo B9g for the CSS rewriting before B10?
- **No plan row owns inline SVG and MathML.** E2 allows them from a list, and E7's narrow form drops them. This todo drops them with a loss. Someone must decide which row writes the lists.
- **Nesting repair was untested before E9.** Plan 5.7 says to repair the node and report a loss, then verify again. This is a research item before the repair todo, not a step here. E9 has since tested repair; see the answer to the question above.
- **The attribute lists are proposals.** E2 states that its tightened version "still blocks attributes by name" and that an allow-list was not tested. The list of dropped URL attributes and of dropped elements beyond E2 (`object`, `embed`, `applet`, `param`, `template`) is ours.
- **The policy.** E1 suggests considering `frame-src 'none'`, untested for nested frames and in Firefox. This todo keeps the tested string.
- **Quirks-mode pages.** `FrameRecord.compatMode: 'quirks'` is written as a standards-mode document, which can change layout. Proposal: add a loss `quirks-mode-changed`. E2 did not test quirks pages.
- **Media types and `data:` contents.** The allowed list keeps markup types out and relies on image and media decoders not running script. E8 loaded SVG and HTML bytes labelled `image/png`, `image/jpeg`, `video/mp4`, `video/webm`, `audio/ogg` and `audio/wav` as `img`, `video`, `audio` and `source` in Chrome 158, Firefox 159 and WebKit 27.2, policy removed: no request, no script. Media decoder flaws are not tested. The list is the only control over what the bytes are, under A and under B.

## Definition of done

- [ ] Claimed: first commit moved this file `ready/` -> `ongoing/`
- [ ] Follows the applicable guidelines
- [ ] Both `/code-review` rounds run per `AGENTS.md`; findings and fixes in commit messages
- [ ] `/write-readable-code` run if code changed; findings fixed or explained, listed in commit messages
- [ ] Prose drafted with `/writing` and reviewed with `/writing-review`
- [ ] `make check` and `make test` green
- [ ] Moved `ongoing/` -> `done/` in the last work commit; plan updated; Implementation Record added
