# B9c: Pack a record stream through a spool, verify, then write

| Field | Value |
|---|---|
| ID | `B9c` |
| Status | `done` |
| Plan | [packmein v1](../../plans/packmein-v1.md), sections 5.1, 5.2, 5.4 and 9.2 (row 9), decisions D15 and D18 |
| Depends on | B9b |
| ADRs | [0004](../../decisions/0004-split-packages-under-packmein-scope.md) |
| Branch | `feat/b9c-spooling-packer` |
| PR title | `feat(core): pack a record stream into verified bytes through a spool` |
| Size | M (planned 350 to 400 lines, tests included) |
| PR | — |

## Decided: design A, verify a skeleton, with E8's four hardening changes

On 2026-12-05 the owner chose design A for E8: "go with A for E8" (plan decision D20). The packer verifies a **skeleton** whose binary data is replaced by tokens, then replaces the tokens by base64. It does not verify the final bytes. Design B (verify the whole bytes with a cap) is not built, and the mix is not chosen. Experiment E8 ([results](../../research/capture-engine/skeleton-verification.md)) tested both designs on 2026-12-04.

Why A: E4 showed that parsing whole large outputs does not fit memory, and A keeps the verified text small, so it never meets the 100 MiB message limit or the 512 MiB string limit. Every E8 attack that released something active needed a hole in the serializer or the scan. The in-page route and Workers are untested.

The four hardening changes are part of the decision:

1. The token prefix is a random nonce the page cannot guess (B9a). A prefix of `pmtoken` plus a counter could be forged from text split by a dropped element, which only step 4 below caught.
2. Step 4 gains an anchored check: each token sits directly after `data:<its media type>;base64,` and before a double quote or `&`. Step 4 without the anchor caught 11 of 28 token attacks; with it, 27 of 28; the verifier caught the last.
3. The verifier's scan of loading addresses is an allowlist (B9d), because a serializer that wrote `iframe src="data:text/html;base64,<token>"` was released and ran code in all three engines.
4. E8's attacks join the cases of [B9e](B9e-hostile-cases.md).

## Goal

Turn a stream of `CaptureItem`s into output bytes and a `Report`, holding resource bytes in a spool, verifying the document skeleton with a host-supplied verifier, and writing to the caller's sink only after the verifier passes.

## Context

- [E4 result](../../research/capture-engine/large-page-memory.md): the spooling packer reached 200 MiB of output at under 16 MiB of heap. "Pack in memory" is the shape to avoid. Items 2, 3, 6 and 9 of the record-format list apply; item 6 (verify a document without the encoded bytes) is **proposed and untested**.
- E4, "Review found two ways to slip a live handler past the elided check": the proposed repair is that the packer writes its own placeholders, verifies the smaller document, and inserts encoded bytes afterwards. This todo builds that repair.
- Plan section 5.2: "The packer writes to a spool, verifies the bytes it will write, and fails closed", and "A caller that streams output receives it only after verification". Plan section 5.2 also says that verifying very large output in a browser is untested, including its transfer to Chrome; this todo does not test it either.
- [B9a](../done/B9a-serializer-documents.md) and [B9b](../done/B9b-serializer-shadow-and-frames.md): the skeleton, its tokens and its tree.

## Scope

**In scope:** stream order and bounds checks, the spool and sink interfaces and an in-memory spool, chunk-wise base64, token replacement, limits on resource bytes and node count, the `Report`.

**Out of scope:** any verifier ([B9d](../done/B9d-browser-verifier.md)); fetching resources (hooks come later, row 11); a spool on disk or in object storage (Chrome and Workers steps); hashing.

## Target files

| File | Change |
|---|---|
| `packages/core/src/bytes.ts` | add `base64Chunks` |
| `packages/core/src/spool.ts` | (new) `Spool`, `Sink`, `memorySpool` |
| `packages/core/src/pack.ts` | (new) `pack`, `PackOptions` |
| `packages/core/src/index.ts` | re-export |
| `packages/core/test/pack.test.ts`, `spool.test.ts`, `bytes.test.ts` | (new, and extended) |

## The exported names

Shapes are proposals.

```ts
// bytes.ts
/** Encodes chunks to base64 as they arrive; carries 0 to 2 bytes between chunks. */
export function base64Chunks(chunks: AsyncIterable<Uint8Array>): AsyncIterable<Uint8Array>   // ASCII bytes

// spool.ts
export interface Spool {
  write(handle: ResourceHandle, index: number, data: Uint8Array): Promise<void>
  read(handle: ResourceHandle): AsyncIterable<Uint8Array>   // chunks in index order
  discard(handle: ResourceHandle): Promise<void>              // drops one resource's chunks
  release(): Promise<void>                                    // always called, also after a failure
}
export interface Sink { write(bytes: Uint8Array): Promise<void> }
export function memorySpool(): Spool

// pack.ts
export interface PackOptions {
  verify: Verifier
  sink: Sink
  spool?: Spool                                // memorySpool() if left out
  route: string                                // for Report.route, such as 'page'
  version: string                              // for Report.version; the caller's package version
  losses?: readonly Loss[]                     // losses found before packing, such as by the walker; added to the report
  url?: string; finalUrl?: string
  options?: CaptureOptions
  now?: () => Date                             // for tests
}
export function pack(items: AsyncIterable<CaptureItem> | Iterable<CaptureItem>, setup: PackOptions): Promise<Report>
```

## How `pack` works

1. **Read the stream.** Each item goes through `boundsViolation` (B8); a violation throws `INVALID_INPUT` naming it. Order is enforced: a second `frame` record with the same id, a `nodes` record for an unknown frame, a chunk without its `resource` record, a gap in chunk indexes, a chunk after `last`, or a stream that ends inside a resource are `INVALID_INPUT`. Chunks go straight to the spool; the packer keeps counts, not bytes.
2. **Limits.** More than `options.limits.nodes ?? RECORD_LIMITS.nodes` element and text operations: `INVALID_INPUT` naming the limit (proposal; no error code fits better, see B8). A stylesheet record whose segments add up to more than `RECORD_LIMITS.textLength` is `INVALID_INPUT`. A resource over `limits.resourceBytes`, or one that would pass `limits.totalBytes`, is marked `oversized`: `spool.discard(handle)` runs, its attribute is dropped and the `Report` says `oversized`. A header whose `bytes` differs from the count of chunk bytes marks the resource `failed` with loss `resource-unreadable`. Neither limit has a default (open question). The node and text limits are `RECORD_LIMITS`, E4's Workers numbers, on every route (D25); the Chrome step overrides them per route once measured.
3. **Serialize** the top frame (the first `frame` record, id 0) with `serializeFrame`, using one `chooseTokenPrefix` over all strings of the capture. The prefix is a random nonce (D20), as B9a says.
4. **Check the skeleton against its uses.** Each `ResourceUse` token must occur exactly once in the skeleton bytes, and no other occurrence of the prefix may exist. **Anchor each token** (hardening change 2 of D20): the text right before it is `data:<the use's media type>;base64,` and the character right after it is a double quote or `&` (the rule E8 tested; CSS and other contexts need their own end characters). If any check fails, throw `UNSAFE_OUTPUT`.
5. **Verify.** (With nesting repair, [B9g](B9g-nesting-repair.md) repeats steps 4 and 5 on the repaired tree; step 3 runs once.) `encodeUtf8(skeleton.html)` and `skeleton.tree` go to `setup.verify`, whose scan of loading addresses is the allowlist of B9d (hardening change 3). A result with `ok: false` throws `UNSAFE_OUTPUT`, with `reason`, `path` and `detail` in the message. Nothing has been written to the sink. The spool is released.
6. **Write.** Walk the skeleton bytes, find each token, and write the bytes before it to the sink, then the base64 of that resource's spool chunks (`base64Chunks(spool.read(handle))`), then continue. A signal that has aborted stops the loop with `ABORTED`; a sink error ends the run, and the bytes already written are the caller's to discard.
7. **Report.** `status` is `complete` when no loss was recorded and every resource is `embedded`, else `partial` (proposal). `stopReason` is `finished` (proposal). `capturedAt` is `now().toISOString()`. Each resource that some attribute used appears once in `resources`, with `outcome`, and `bytes`, `sha256` and `via` from its header when present. A resource that nothing used (its only user was dropped) is left out of `resources` and its chunks are discarded (proposal). `setup.losses` and the serializer's losses make up `Report.losses`.

Why design A is safe, in three claims:

1. Every byte inserted after verification is from `A-Za-z0-9+/=`.
2. Each insertion point is a token that the verifier saw inside an attribute value of the verified tree; the exact tree match (B9d) proves the token is where the serializer put it, and the anchor of step 4 proves what stands around it.
3. Base64 cannot end a quoted value, close a comment or a style element, or open a tag, inside `srcdoc` either. It would change the parse only in a tag name, an attribute name, or just after an `&` (a legacy character reference); the tree match and the anchor keep tokens out of those places.

E8 tested these claims and found no counterexample, which is not a proof (see the results page). Two things stay outside them: what the bytes are (a resource's bytes are never parsed, so the media type allowlist of B9a is the only control), and CSS, where row 11 must write its own rules.

## Steps

- [x] Write `base64Chunks` and its tests first (carry across chunk sizes 1 to 5).
- [x] Write `spool.ts`.
- [x] Write `pack` as small functions, one per numbered step.
- [x] Write the tests with a fake `Verifier` (one that returns ok, one that records its input, one that fails).
- [x] Re-export names; run knip.

## Edge cases (must be covered)

| Input | Expected |
|---|---|
| The text fixture's records, verifier returns ok | Sink receives exactly the skeleton bytes; report `complete`, no resources, no losses |
| One image of 700,000 bytes in 3 chunks used by one `img` | Sink bytes equal skeleton with the token replaced by standard base64 of the bytes (checked against an independent encoding in the test); report lists it `embedded` |
| Chunk sizes 1, 2, 3, 4, 5 and 262,144 | Same base64 as encoding the whole at once |
| Verifier returns `ok: false` | `UNSAFE_OUTPUT`; sink never written; `spool.release` called once |
| A token deleted, doubled, or an unknown token with the same prefix (E8 attacks) | `UNSAFE_OUTPUT` at step 4; sink never written |
| A token moved into `alt`, text, an attribute name or a `style` element; two tokens swapped; the media type in the address changed; a character after the token (E8) | `UNSAFE_OUTPUT` at the anchor or at the verifier; sink never written |
| A page whose text is split by a dropped element so that the pieces join into the prefix, with the default prefix (E8) | Under the random nonce, no collision and output released; with a fixed prefix, step 4 fails closed |
| Verifier throws | Same as failing: `UNSAFE_OUTPUT` with the cause kept |
| A page string contains the token prefix, and a base64-looking 300-letter `A` run with `/onclick=x()` | Prefix changes; output bytes contain the string unchanged and escaped; E4 bypass input 1 and 2 (see B9e) are only strings |
| A chunk of 262,145 bytes | `INVALID_INPUT` |
| Chunk index gap, chunk after `last`, chunk without header, stream ends mid-resource | `INVALID_INPUT` each |
| Header says 10 bytes, chunks hold 9 | `failed`; attribute dropped; `resource-unreadable`; report `partial` |
| `limits.resourceBytes: 100` and a 200-byte resource | `oversized`; no bytes in output |
| `limits.nodes: 3` and 4 operations | `INVALID_INPUT` |
| Signal aborted before verify, and during write | `ABORTED` both times; spool released |
| Same handle used by two `img` | Both tokens replaced; resource listed once; bytes counted once in the report |
| A resource with status `blocked` | `blocked` in the report; attribute dropped |
| A sink that throws on the second write | The error propagates; spool released |
| One 200 MiB resource of 800 chunks, used once, with a counting spool | The packer holds at most one chunk and the skeleton at a time (checked by the counting spool, not by RSS); a resource used twice is read from the spool twice |
| A loaded resource that nothing uses | Left out of `resources`; `spool.discard` called |
| A stylesheet record of 3 segments of 600,000 units each | `INVALID_INPUT` |

## Acceptance criteria

All rows pass on Node and Bun. The sink is never touched before verification passes. `pack` never holds more than one chunk of a resource in memory.

## Tests

`node:test`, no browser, at least 22 cases. A real-browser proof of the whole path is [B9e](B9e-hostile-cases.md) and [B10](B10-page-walker-and-bundle.md).

## Verification

```sh
pnpm exec knip
make ci
```

## Docs to update

The plan, section 9.2; `packages/core/README.md`.

## Risks and open questions

- **Design A is decided (D20), and its limits stay.** E8 has run, and no further research is needed. The in-page route and Workers are untested, and the claims of "Why design A is safe" are tested but not proved.
- **Verifying very large output in Chrome** (transfer to Chrome included) is measured for the Chrome-driven route (E8): the skeleton is small because resource bytes never enter it, so under design A no transfer limit applies. The in-page route and Workers are still untested.
- **Design B and the mix are not built.** A later decision that adds a whole-bytes check would need a new todo. It would also need a cap on output bytes (E8 verified 500 MiB; the browser cannot hold text over 512 MiB) and a `Verifier` that takes chunks, because one 100 MiB message hangs the Chrome driver. The intended tree would name a large value by length and SHA-256.
- **Decided: see D29** (25 MiB per resource, 200 MiB in all, provisional). **No default for `limits.resourceBytes` and `limits.totalBytes`** was the state here. The owner's D25 answer set only the node count, the text and stylesheet size and the frame depth of 8, so these two stay undecided. E4 found 200 MiB of output workable for memory only; CPU, time and request limits are unmeasured. Without a default a page can ask for unbounded spool.
- **Decided: see D27** (only a loss that drops content makes a file `partial`). **`status: 'partial'` for any loss** is our reading of plan 5.4 ("A timeout with a usable page gives a partial file"). With every style dropped (B9a; decided in D24, with the loss `style-dropped`), any styled page is `partial`. The owner decided the drop, not whether every loss makes a file `partial`; the owner may prefer losses that are only informational.
- **Where `version` and `sha256` come from.** The caller passes `version`; the host supplies `sha256` in the header (see B8).
- **Duplicate embeds.** A resource used twice is written twice, because `data:` addresses cannot share bytes. That costs size against the 1.6 factor of plan 7.2.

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

- `pack(items, setup)` in `packages/core/src/pack.ts` follows the seven steps. It reads the stream into a spool, serializes the top frame once under a `chooseTokenPrefix` nonce, checks the tokens, awaits the host's `Verifier`, and only then writes the skeleton to the sink with each token replaced by base64. A refusal, a throw or an answer other than `ok: true` rejects with `UNSAFE_OUTPUT` before the sink gets a byte, and the spool's `release()` runs once on every path.
- The work sits in five new modules beside `pack.ts`: `items.ts` (a plain copy of each item, every property read once), `stream.ts` (order, limits, spooling), `skeleton.ts` (`checkTokens` and the writer), `spool.ts` (`Spool`, `Sink`, `memorySpool`) and `abort.ts`. `base64Chunks` is in `bytes.ts`. `index.ts` exports `pack`, `PackOptions`, `base64Chunks`, `memorySpool`, `Spool` and `Sink`; `checkTokens(html, prefix, uses)` stays internal and returns the sites by position, which B9g can call as its `checkSkeleton`.
- Tests: 58 new cases (`pack`, `pack-input`, `pack-limits`, `skeleton`, `spool`, `bytes-base64`), among them every edge-case row of the todo, a 200 MiB resource of 800 chunks, E8-style token attacks on `checkTokens`, hostile items (throwing getters, Proxies, wrong types), and abort tests. Core passes 205 tests on Node and on Bun. No browser ran: the verifier in the tests is a fake.
- The change is about 1,180 lines of source and 1,380 lines of tests, against 350 to 400 planned. The limits and abort work that the reviews asked for made up most of the difference.

### Deviations and additions

- **Anchor is stricter than E8's.** The character after a token must be a double quote or its escaped form (`&quot;`, `&amp;quot;` one level deeper, and so on), not any `&`. E8 tested a bare `&`; every token the serializer writes ends its attribute value, so nothing legitimate is refused. A token inside a `style` element's text that copies the lead and the quote passes the anchor; the verifier's exact tree match is what stops it.
- **`PackOptions.randomHex`** is new (for tests, like `now`): it lets a test fix the nonce and so reproduce E8's split-prefix attack.
- **B10's `getters` and `flags` are not in `PackOptions`.** B10's todo says B9c's `PackOptions` gains them; B9c's todo does not, so B10 adds them in its own PR, as the B9c todo requires.
- **Limits, none of them named in the todo:** `limits.nodes` cannot exceed `RECORD_LIMITS.nodes`, because the serializer's own budget is that number; `limits.frameDepth` over `MAX_FRAME_DEPTH` is refused when the options are read. The reader mirrors the serializer's budget (all operations plus unwritten records, up to 100,000) so a refusal comes before bytes are spooled. Frames, resources and chunks together are capped at 100,000, a stylesheet at 100,000 segments, and the text the reader holds (text, names, values, addresses, handles) at 2^27 code units, the serializer's output ceiling. A canvas image, a form value and a resource handle are limited to `RECORD_LIMITS.attributeLength`. A stylesheet's copy keeps no text.
- **Decided: see D26** (`totalBytes` bounds the embedded bytes only; the spool reading is gone) **and D34** (no `limits.spoolBytes`; a host that spools in memory bounds it). **`limits.totalBytes` has two readings, and the packer applied both.** It bounds the bytes held in the spool, counting every loaded resource whether or not a page uses it (use is known only when the stream ends), and the raw bytes of all embeds, so a resource used twice counts twice; the second is refused with `INVALID_INPUT` after serialization. Neither `resourceBytes` nor `totalBytes` has a default, as the todo says.
- **Report:** `resources` lists the resources the serializer looked up, so a blocked or failed resource on a kept attribute appears with its outcome. A loaded resource refused for its media type, or on a slot that is not allowed, is not listed; its loss code says why. `bytes`, `sha256` and `via` come from the header only.
- **Abort:** the signal is listened to, not only polled. The stream, the verifier, the sink and the spool's writes and discards give way to it; `spool.read` and `spool.release` are checked between chunks but not raced.
- **Sink writes are bounded, not equal.** Text is cut at 87,381 code units and never inside a surrogate pair; one base64 write is at most 4/3 of a chunk plus the carried bytes (about 350 KB).
- A spool that returns a chunk over `chunkBytes`, or a different total than was written, fails the run with `UNSAFE_OUTPUT`; the todo is silent here.
- No changeset (D23): the published `@packmein/core` surface grows, and the owner decides when it ships.

### Reviews

- First Opus review: no way to get unverified bytes past the token check, and nothing reached the sink early. It found two Proxy lists whose length was read on each loop (an attribute list and a stylesheet's segments), page text held without a total, a `limits.nodes` that disagreed with the serializer, `frameDepth` checked after the whole read, an abort that was only polled, a verifier that threw an unprintable value, and unequal sink writes. All fixed with tests except the write size, which is documented. Findings left as they are: `totalBytes` semantics (above) and the report rule for refused media types.
- Second Opus review of the fixed diff: an unhandled rejection when a signal aborts while the verifier is called, a sink or spool call that an abort could not end, output not bounded by `totalBytes`, an unbounded count of empty chunks, resource handles that were not counted, stream and `losses` inputs that threw a `TypeError`, and two tests that did not test their names. All fixed or removed, with tests. Left open: `spool.read` and `spool.release` are not raced against an abort, and a loaded resource that nothing uses still counts toward `totalBytes` while the stream is read.
- Readability review by a fresh reader (a subagent with the diff and the skill only): ten findings, among them a `Map` subclass whose `get` records use, success and failure cleanup split by hand in `pack`, four similar counters in the reader, and a boundary test that read before its guard. We fixed them in a separate commit, except braces on multi-line `if` statements, which the formatter writes without braces, and a few nits.

### Prose review

The README section and this record were drafted with the `writing` skill. The `writing-review` pass was a self-review by the author, with the skill's mechanical scan (banned openers, hedges, emphatics, passives, thesis and paragraph heads); no independent reader has judged the prose. It found long list-style bullets in this record, which stay because each bullet holds one separate fact.

### Still open

- The browser verifier (B9d), the hostile cases of E8 and E2 against a real parser (B9e, B9f) and the nesting repair (B9g, which repeats steps 4 and 5). Until B9d, the whole path is proved only with a fake verifier.
- The in-page route, Workers and a spool on disk or in object storage; verifying very large output in a browser stays untested, as the plan says.
- Owner questions (decided: see D26, D27, D29, D32, D33 and D34): whether `totalBytes` should bound spool and output as it does now, whether any loss should make a file `partial` (the todo's reading is kept), and defaults for `resourceBytes` and `totalBytes`.
- B10 adds `getters`, `flags` and the loss code `getters-replaced` to the report and to `PackOptions`.
