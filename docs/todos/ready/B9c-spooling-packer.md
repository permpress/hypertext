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

## Decision needed before B9a starts

Plan 5.2 says the packer "verifies the bytes it will write", and E2 verifier rule 1 says to verify the encoded bytes. This todo, as drafted, verifies a **skeleton** whose binary data is replaced by tokens, because E4 showed that parsing whole large outputs does not fit memory. E4 marks that repair "proposed and untested", and it narrows plan 5.2. The owner must choose before B9a starts, because B9a and B9b write tokens into the tree, and the answer goes into this file in the owner's words:

- **A (drafted here):** verify the skeleton, with the safety argument below, proved only by the hostile cases of [B9e](B9e-hostile-cases.md). A failure there returns this todo to design.
- **B (fallback):** verify the full encoded bytes, with a size cap above which the in-page route refuses (`INVALID_INPUT`). The cap is unmeasured; E4 found whole-output parsing fails for large pages. B drops the tokens, the skeleton check (step 4) and the insertion step; the rest stays.

Which to pick may need a small experiment first (call it E8: A's tokens against E4's two bypass inputs, and a 200 MiB output verified in Chrome). That is research, not a step of this todo.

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
3. **Serialize** the top frame (the first `frame` record, id 0) with `serializeFrame`, using one `chooseTokenPrefix` over all strings of the capture.
4. **Check the skeleton against its uses.** Each `ResourceUse` token must occur exactly once in the skeleton bytes, and no other occurrence of the prefix may exist. If not, throw `UNSAFE_OUTPUT`.
5. **Verify.** `encodeUtf8(skeleton.html)` and `skeleton.tree` go to `setup.verify`. A result with `ok: false` throws `UNSAFE_OUTPUT`, with `reason`, `path` and `detail` in the message. Nothing has been written to the sink. The spool is released.
6. **Write.** Walk the skeleton bytes, find each token, and write the bytes before it to the sink, then the base64 of that resource's spool chunks (`base64Chunks(spool.read(handle))`), then continue. A signal that has aborted stops the loop with `ABORTED`; a sink error ends the run, and the bytes already written are the caller's to discard.
7. **Report.** `status` is `complete` when no loss was recorded and every resource is `embedded`, else `partial` (proposal). `stopReason` is `finished` (proposal). `capturedAt` is `now().toISOString()`. Each resource that some attribute used appears once in `resources`, with `outcome`, and `bytes`, `sha256` and `via` from its header when present. A resource that nothing used (its only user was dropped) is left out of `resources` and its chunks are discarded (proposal). `setup.losses` and the serializer's losses make up `Report.losses`.

Why design A is safe, in three claims:

1. Every byte inserted after verification is from `A-Za-z0-9+/=`.
2. Each insertion point is a token inside a double-quoted attribute value of the verified tree; the exact tree match (B9d) proves the token is where the serializer put it.
3. Base64 cannot end a quoted value or open a tag, inside `srcdoc` either.

These claims are **untested**. B9e must include E4's two bypass inputs.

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

- **Owner decision A or B** (top of this file). It may need research (E8) if the owner wants the scheme proved before it is built.
- **Verifying very large output in Chrome** (transfer to Chrome included) is untested, as the plan says; the Chrome step must show it. Here the skeleton is small because resource bytes never enter it.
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
