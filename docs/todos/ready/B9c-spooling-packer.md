# B9c: Pack a record stream through a spool, verify, then write

| Field | Value |
|---|---|
| ID | `B9c` |
| Status | `ready` |
| Plan | [packmein v1](../../plans/packmein-v1.md), sections 5.1, 5.2, 5.4 and 9.2 (row 9), decisions D15 and D18 |
| Depends on | B9b |
| ADRs | [0004](../../decisions/0004-split-packages-under-packmein-scope.md) |
| Branch | `feat/b9c-spooling-packer` |
| PR title | `feat(core): pack a record stream into verified bytes through a spool` |
| Size | M (planned 350 to 400 lines, tests included) |
| PR | — |

## Decision needed before B9a starts: recommended A (hardened), awaiting owner

Plan 5.2 says the packer "verifies the bytes it will write", and E2 verifier rule 1 says to verify the encoded bytes. This todo, as drafted, verifies a **skeleton** whose binary data is replaced by tokens, because E4 showed that parsing whole large outputs does not fit memory. The owner must choose before B9a starts, because B9a and B9b write tokens into the tree, and the answer goes into this file in the owner's words. Experiment E8 ([results](../../research/capture-engine/skeleton-verification.md)) tested both choices on 2026-12-04.

- **A:** verify the skeleton, then replace tokens by base64. E8 found no bypass of it once hardened, in 131 hand-built attacks and the generated runs; as drafted, it released serializer-written holes. The four hardening changes are below.
- **B:** verify the full encoded bytes, with a size cap. E8 verified 500 MiB of output in Chrome 158, so memory is not the limit it was feared to be; the limits are transfer, the cap of one string, and cost.
- **Mix:** A as the rule, plus a whole-bytes check on routes that drive Chrome, up to a cap, as a second line.

**Recommendation (E8; the owner decides): A with the four changes.** Reasons (reasoning, untested on the in-page route and Workers): it should suit every route, including those, where B needs the whole output in the verifier's memory (about 7 times its size in Chrome at 200 MiB in the E8 run, untested in a page or a Worker); the skeleton stays small, so it never meets the 100 MiB message limit or the 512 MiB string limit; and every attack that released something active needed a hole in the serializer, which B has too. Status: **recommended, awaiting owner.** The owner's words, when given, go here with a reading marked as an agent's.

What E8 changed in this todo, if the owner picks A:

1. The token prefix is a random nonce the page cannot guess (B9a), because a prefix of `pmtoken` plus a counter could be forged from text split by a dropped element, which only step 4 below caught.
2. Step 4 gains an anchored check: each token sits directly after `data:<its media type>;base64,` and before a double quote or `&`. Step 4 alone caught 11 of 28 token attacks; with the anchor, 27 of 28; the verifier caught the last.
3. The verifier's scan of loading addresses becomes an allowlist (B9d), because a serializer that wrote `iframe src="data:text/html;base64,<token>"` was released and ran code in all three engines.
4. The attack list of E8 joins the cases of [B9e](B9e-hostile-cases.md).

Under B instead, see "If the owner picks B or the mix" in the risks below.

## Goal

Turn a stream of `CaptureItem`s into output bytes and a `Report`, holding resource bytes in a spool, verifying the document skeleton with a host-supplied verifier, and writing to the caller's sink only after the verifier passes.

## Context

- [E4 result](../../research/capture-engine/large-page-memory.md): the spooling packer reached 200 MiB of output at under 16 MiB of heap. "Pack in memory" is the shape to avoid. Items 2, 3, 6 and 9 of the record-format list apply; item 6 (verify a document without the encoded bytes) is **proposed and untested**.
- E4, "Review found two ways to slip a live handler past the elided check": the proposed repair is that the packer writes its own placeholders, verifies the smaller document, and inserts encoded bytes afterwards. This todo builds that repair.
- Plan section 5.2: "The packer writes to a spool, verifies the bytes it will write, and fails closed", and "A caller that streams output receives it only after verification". Plan section 5.2 also says that verifying very large output in a browser is untested, including its transfer to Chrome; this todo does not test it either.
- [B9a](B9a-serializer-documents.md) and [B9b](B9b-serializer-shadow-and-frames.md): the skeleton, its tokens and its tree.

## Scope

**In scope:** stream order and bounds checks, the spool and sink interfaces and an in-memory spool, chunk-wise base64, token replacement, limits on resource bytes and node count, the `Report`.

**Out of scope:** any verifier ([B9d](B9d-browser-verifier.md)); fetching resources (hooks come later, row 11); a spool on disk or in object storage (Chrome and Workers steps); hashing.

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
2. **Limits.** More than `options.limits.nodes ?? RECORD_LIMITS.nodes` element and text operations: `INVALID_INPUT` naming the limit (proposal; no error code fits better, see B8). A stylesheet record whose segments add up to more than `RECORD_LIMITS.textLength` is `INVALID_INPUT`. A resource over `limits.resourceBytes`, or one that would pass `limits.totalBytes`, is marked `oversized`: `spool.discard(handle)` runs, its attribute is dropped and the `Report` says `oversized`. A header whose `bytes` differs from the count of chunk bytes marks the resource `failed` with loss `resource-unreadable`. Neither limit has a default (open question).
3. **Serialize** the top frame (the first `frame` record, id 0) with `serializeFrame`, using one `chooseTokenPrefix` over all strings of the capture. Under the recommendation the prefix is a random nonce, as B9a says.
4. **Check the skeleton against its uses.** Each `ResourceUse` token must occur exactly once in the skeleton bytes, and no other occurrence of the prefix may exist. **Anchor each token** (recommended after E8): the text right before it is `data:<the use's media type>;base64,` and the character right after it is a double quote or `&` (the rule E8 tested; CSS and other contexts need their own end characters). If any check fails, throw `UNSAFE_OUTPUT`.
5. **Verify.** `encodeUtf8(skeleton.html)` and `skeleton.tree` go to `setup.verify`, whose scan of loading addresses is the allowlist of B9d. A result with `ok: false` throws `UNSAFE_OUTPUT`, with `reason`, `path` and `detail` in the message. Nothing has been written to the sink. The spool is released.
6. **Write.** Walk the skeleton bytes, find each token, and write the bytes before it to the sink, then the base64 of that resource's spool chunks (`base64Chunks(spool.read(handle))`), then continue. A signal that has aborted stops the loop with `ABORTED`; a sink error ends the run, and the bytes already written are the caller's to discard.
7. **Report.** `status` is `complete` when no loss was recorded and every resource is `embedded`, else `partial` (proposal). `stopReason` is `finished` (proposal). `capturedAt` is `now().toISOString()`. Each resource that some attribute used appears once in `resources`, with `outcome`, and `bytes`, `sha256` and `via` from its header when present. A resource that nothing used (its only user was dropped) is left out of `resources` and its chunks are discarded (proposal). `setup.losses` and the serializer's losses make up `Report.losses`.

Why design A is safe, in three claims:

1. Every byte inserted after verification is from `A-Za-z0-9+/=`.
2. Each insertion point is a token that the verifier saw inside an attribute value of the verified tree; the exact tree match (B9d) proves the token is where the serializer put it, and the anchor of step 4 proves what stands around it.
3. Base64 cannot end a quoted value, close a comment or a style element, or open a tag, inside `srcdoc` either. It would change the parse only in a tag name, an attribute name, or just after an `&` (a legacy character reference); the tree match and the anchor keep tokens out of those places.

E8 tested these claims and found no counterexample, which is not a proof (see the results page). Two things stay outside them: what the bytes are (a resource's bytes are never parsed, so the media type allowlist of B9a is the only control), and CSS, where row 11 must write its own rules.

## Steps

- [ ] Write `base64Chunks` and its tests first (carry across chunk sizes 1 to 5).
- [ ] Write `spool.ts`.
- [ ] Write `pack` as small functions, one per numbered step.
- [ ] Write the tests with a fake `Verifier` (one that returns ok, one that records its input, one that fails).
- [ ] Re-export names; run knip.

## Edge cases (must be covered)

| Input | Expected |
|---|---|
| The text fixture's records, verifier returns ok | Sink receives exactly the skeleton bytes; report `complete`, no resources, no losses |
| One image of 700,000 bytes in 3 chunks used by one `img` | Sink bytes equal skeleton with the token replaced by standard base64 of the bytes (checked against an independent encoding in the test); report lists it `embedded` |
| Chunk sizes 1, 2, 3, 4, 5 and 262,144 | Same base64 as encoding the whole at once |
| Verifier returns `ok: false` | `UNSAFE_OUTPUT`; sink never written; `spool.release` called once |
| A token deleted, doubled, or an unknown token with the same prefix (E8) | `UNSAFE_OUTPUT` at step 4; sink never written |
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

- **Owner decision A or B** (top of this file): recommended A, awaiting owner. E8 has run, so no further research is needed to decide.
- **Verifying very large output in Chrome** (transfer to Chrome included) is now measured for the Chrome-driven route (E8): the skeleton is small because resource bytes never enter it, so under A no transfer limit applies. The in-page route and Workers are still untested.
- **If the owner picks B or the mix.** B drops tokens, step 4, the anchor and the replacement walk of step 6; `pack` writes the whole output to the spool, then hands it to the verifier, then to the sink, and the spool must hold the output (up to 500 MiB, which E8 verified). B needs a cap on output bytes (`INVALID_INPUT`; a value of 400 MiB is within what E8 verified; above 512 MiB the browser cannot hold the text), and a `Verifier` that takes a stream of chunks (one 100 MiB message hangs Chrome's driver). The intended tree needs a way to name a large value (length and SHA-256) so that the packer need not hold two copies. The mix keeps A and adds the whole-bytes check on Chrome routes, up to a cap, by writing to the spool first, verifying it, and only then copying to the sink; its cost is the second verification and its transfer.
- **No default for `limits.resourceBytes` and `limits.totalBytes`.** E4 found 200 MiB of output workable for memory only; CPU, time and request limits are unmeasured. Without a default a page can ask for unbounded spool.
- **`status: 'partial'` for any loss** is our reading of plan 5.4 ("A timeout with a usable page gives a partial file"). With every style dropped (B9a), any styled page is `partial`. The owner may prefer losses that are only informational.
- **Where `version` and `sha256` come from.** The caller passes `version`; the host supplies `sha256` in the header (see B8).
- **Duplicate embeds.** A resource used twice is written twice, because `data:` addresses cannot share bytes. That costs size against the 1.6 factor of plan 7.2.

## Definition of done

- [ ] Claimed: first commit moved this file `ready/` -> `ongoing/`
- [ ] Follows the applicable guidelines
- [ ] Both `/code-review` rounds run per `AGENTS.md`; findings and fixes in commit messages
- [ ] `/write-readable-code` run if code changed; findings fixed or explained, listed in commit messages
- [ ] Prose drafted with `/writing` and reviewed with `/writing-review`
- [ ] `make check` and `make test` green
- [ ] Moved `ongoing/` -> `done/` in the last work commit; plan updated; Implementation Record added
