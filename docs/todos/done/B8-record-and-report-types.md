# B8: Define the record, report and option types in `@packmein/core`

| Field | Value |
|---|---|
| ID | `B8` |
| Status | `done` |
| Plan | [packmein v1](../../plans/packmein-v1.md), sections 5.1, 5.3, 5.4, 6 and 9.2 (row 8), decision D18 |
| Depends on | B7 |
| ADRs | [0004](../../decisions/0004-split-packages-under-packmein-scope.md) |
| Branch | `feat/b8-core-types` |
| PR title | `feat(core): add record, report and option types` |
| Size | M (planned 250 to 350 changed lines, tests included) |
| PR | — |

## Goal

Give every later todo one set of types to build on: the records a capture route emits, the report a capture returns, the options a caller passes, and the hooks a host supplies. All of it lives in `@packmein/core`, runs anywhere, and imports no browser or Node interface.

## Context

- [Plan](../../plans/packmein-v1.md), section 5.1: records are nodes, styles, frozen element state, frames and resources by handle. Binary data never sits in a node record.
- Plan sections 5.3 and 5.4: the exact `CaptureOptions` and `Report` shapes, and the error codes. `ERROR_CODES` in `packages/core/src/errors.ts` already holds all eight codes, `UNSUPPORTED_OPTION` included.
- Plan D18 and [E4](../../research/capture-engine/large-page-memory.md), "The record format and verifier should change before the core fixes them": items 1, 4 and 5 and the table of provisional limits fix the chunk size (256 KiB), the node limit (100,000), and the text and stylesheet limit (1 MiB).
- [B1](../done/B1-workspace-and-core.md), Implementation Record, "Still open": `AbortSignal` is not in core's language library, so core needs a declared choice. This todo makes it.
- `packages/core/tsconfig.json` and `scripts/check-core-references.mjs`: core compiles with `lib: es2024` and `types: []`, so `document`, `process`, `AbortSignal`, `TextEncoder` and `crypto` do not exist there.

## Scope

**In scope:** the types and constants below, a size check for one stream item, the tests, and the README of `@packmein/core`.

**Out of scope:** reading a page into records ([B10](B10-page-walker-and-bundle.md)); turning records into a file ([B9a](B9a-serializer-documents.md) to [B9c](B9c-spooling-packer.md)); how stylesheets are rewritten (row 11 of plan section 9.2, after B10); the hooks that need a DOM type (`closedShadowRoot`, `elementImage`), which [B10](B10-page-walker-and-bundle.md) defines in `@packmein/browser`.

## Target files

| File | Change |
|---|---|
| `packages/core/src/limits.ts` | (new) `RECORD_LIMITS`, `boundsViolation` |
| `packages/core/src/records.ts` | (new) every record and stream item type |
| `packages/core/src/options.ts` | (new) `CaptureOptions`, `AbortSignalLike`, `OPTION_DEFAULTS` |
| `packages/core/src/report.ts` | (new) `Report`, `ReportResource`, `Loss`, `LOSS_CODES` |
| `packages/core/src/hooks.ts` | (new) the hooks that need no DOM type |
| `packages/core/src/index.ts` | re-export every name below; this is how knip sees them used |
| `packages/core/test/limits.test.ts`, `records.test.ts`, `types.test.ts`, `options.test.ts` | (new) |
| `packages/core/README.md`, `packages/core/package.json` | say what the package holds now (`description`) |

## The exported names

Every name is exported from `src/index.ts`. The shapes are **proposals**: the plan names the record kinds and gives only `CaptureOptions` and `Report` in full.

```ts
// limits.ts
export const RECORD_LIMITS: {
  readonly chunkBytes: 262_144        // E4: 256 KiB raw per resource chunk
  readonly opsPerBatch: 1_000         // node operations in one `nodes` record (ours, not from E4)
  readonly textLength: 1_048_576      // UTF-16 code units in one text node or one stylesheet segment
  readonly attributeLength: 4_194_304 // code units in one attribute value
  readonly nodes: 100_000             // elements plus text nodes in one capture
}
export function boundsViolation(item: CaptureItem): string | undefined

// records.ts
export type FrameId = number          // 0 is the top frame
export type NodeId = number           // per frame; 0 is the document, others count up in document order
export type ResourceHandle = string   // chosen by the route; unique in one capture
export type AttributeValue = string | { resource: ResourceHandle }
export interface Attribute { name: string; namespace?: string; value: AttributeValue }
export interface ElementOp {
  op: 'element'; id: NodeId; parent: NodeId
  namespace: 'html' | 'svg' | 'math'; name: string
  attributes: Attribute[]; childFrame?: FrameId   // an iframe's content, captured as another frame
}
export interface TextOp { op: 'text'; id: NodeId; parent: NodeId; text: string }
export interface ShadowOp { op: 'shadow'; id: NodeId; host: NodeId; mode: 'open' | 'closed' }
export type NodeOp = ElementOp | TextOp | ShadowOp
export interface FrameRecord {
  kind: 'frame'; frame: FrameId; url: string
  compatMode: 'standards' | 'quirks'
}
export interface NodesRecord { kind: 'nodes'; frame: FrameId; ops: NodeOp[] }
export type CssSegment = string | { resource: ResourceHandle }
export interface StylesheetRecord {
  kind: 'stylesheet'; frame: FrameId
  scope: NodeId       // the document (0) or a shadow root
  owner?: NodeId      // the `style` or `link` element, absent for an adopted sheet
  media?: string; segments: CssSegment[]
}
export type ElementState =
  | { type: 'checked'; checked: boolean } | { type: 'value'; value: string }
  | { type: 'selected'; selected: boolean } | { type: 'open'; open: boolean }
  | { type: 'canvas'; image: ResourceHandle }
export interface StateRecord { kind: 'state'; frame: FrameId; node: NodeId; state: ElementState }
export interface ResourceRecord {                 // the header; bytes follow as chunks
  kind: 'resource'; handle: ResourceHandle; url: string
  status: 'loaded' | 'failed' | 'blocked' | 'oversized'
  mediaType?: string; bytes?: number; sha256?: string; via?: string
}
export type CaptureRecord = FrameRecord | NodesRecord | StylesheetRecord | StateRecord | ResourceRecord
export interface ResourceChunk {
  kind: 'chunk'; handle: ResourceHandle; index: number   // from 0, ascending
  data: Uint8Array; last: boolean                          // at most RECORD_LIMITS.chunkBytes
}
export type CaptureItem = CaptureRecord | ResourceChunk

// options.ts
export interface AbortSignalLike {
  readonly aborted: boolean
  readonly reason?: unknown
  addEventListener(type: 'abort', listener: () => void, options?: { once?: boolean }): void
  removeEventListener(type: 'abort', listener: () => void): void
}
export interface CaptureOptions { /* exactly plan section 5.3, with signal?: AbortSignalLike */ }
export const OPTION_DEFAULTS: Readonly<Pick<CaptureOptions,
  'javascript' | 'cookies' | 'viewport' | 'formText' | 'media' | 'fonts' | 'allowPrivateNetwork'>>

// report.ts
export type ResourceOutcome = 'embedded' | 'failed' | 'blocked' | 'oversized'
export interface ReportResource { url: string; outcome: ResourceOutcome; bytes?: number; sha256?: string; via?: string }
export interface Loss { code: string; detail: string }
export interface Report { /* exactly plan section 5.4 */ }
export const LOSS_CODES: readonly ['frame-unreadable', 'resource-unreadable']

// hooks.ts
export interface ResourceRequest { url: string; frame: FrameId; kind: 'image' | 'font' | 'media' | 'stylesheet' | 'other' }
export type FetchResource = (request: ResourceRequest, signal?: AbortSignalLike) => AsyncIterable<CaptureItem>
export type CaptureFrame = (request: { frame: FrameId; url: string }, signal?: AbortSignalLike) => AsyncIterable<CaptureItem>
export interface CaptureHooks { fetchResource?: FetchResource; captureFrame?: CaptureFrame }
```

The rules that go with the shapes:

- A `CaptureRecord` holds no binary and no `undefined`: `JSON.parse(JSON.stringify(record))` returns an equal record. Optional fields are left out, not set to `undefined`, because `exactOptionalPropertyTypes` is on.
- Only a `ResourceChunk` holds bytes (D18). A `data:` address that a page already holds is a resource too: the route turns it into a `ResourceRecord` and chunks, so no base64 sits in any record.
- Stream order: a `frame` record before the `nodes` of its frame; a `resource` record before its chunks; chunk indexes count up from 0 and exactly one chunk has `last: true`. B8 documents the order; [B9c](B9c-spooling-packer.md) enforces it.
- Parents come before children in a `nodes` record. The first `element` of a frame has `parent: 0`.
- `boundsViolation(item)` returns a message, or `undefined` when the item is within `RECORD_LIMITS`: a chunk over `chunkBytes`; a `nodes` record over `opsPerBatch` operations; a text operation or stylesheet segment over `textLength`; an attribute value, a `url` or a `media` string over `attributeLength`. A stylesheet split into many segments is not caught here: [B9c](B9c-spooling-packer.md) also sums text per stylesheet against `textLength`.
- `LOSS_CODES` lists the two codes that fixtures already use (`packages/harness/fixtures/*/fixture.json`). Each later todo that creates a loss code appends it (B9a to B9c list theirs); `Loss.code` stays `string`, as in the plan.

## Steps

- [x] Write `limits.ts` with the five numbers. Say in a comment that the numbers come from the E4 table of provisional limits and that a deployed Workers test may change them.
- [x] Write `records.ts`. Keep `ElementOp`, `TextOp` and `ShadowOp` apart and share nothing but `id`, so jscpd (10 duplicated lines fail) has nothing to flag.
- [x] Write `options.ts`: copy the `CaptureOptions` block of plan section 5.3 and replace `AbortSignal` with `AbortSignalLike`. `OPTION_DEFAULTS` holds only values the plan states: `javascript: true`, `cookies: 'isolated'`, `viewport: { width: 1280, height: 800 }`, `formText: false`, `media: 'poster'`, `fonts: 'embed'`, `allowPrivateNetwork: false`. `scroll` has no entry because its default depends on the route; `timeouts` and `limits` have none because the plan gives no values (see the open questions).
- [x] Write `report.ts` from plan section 5.4. Name the element type of `resources` `ReportResource`.
- [x] Write `hooks.ts`.
- [x] Write `boundsViolation`.
- [x] Re-export every name from `src/index.ts` with `export type` for types and plain `export` for `RECORD_LIMITS`, `boundsViolation`, `OPTION_DEFAULTS` and `LOSS_CODES`.
- [x] Write the tests below.
- [x] Replace "holds only error types" in `packages/core/README.md` and `description` in `package.json`; keep the sentence that nothing saves a page yet.
- [x] Run `pnpm exec knip` and fix what it reports.

## How knip sees the exports

Knip reports an export in a source file that nothing imports, and ignores names exported from an entry file (`knip.json`: `test/**/*.test.ts` and the `exports` entry of `package.json`). Checked on 2026-12-04 in a scratch file: a type re-exported from `src/index.ts` passed; an unre-exported type and constant in the same file were reported. So every name above is re-exported from `src/index.ts`, which is also the public API, and the tests import from `../src/index.ts`. A type with no run-time use is exercised by `types.test.ts`, which `tsc -p tsconfig.test.json` checks in `typecheck`.

## Edge cases (must be covered)

| Input | Expected |
|---|---|
| A chunk of 262,144 bytes, and one of 262,145 | `boundsViolation` returns `undefined` for the first and a message naming the chunk for the second |
| A `nodes` record with 1,000 operations, and one with 1,001 | Within the limit, and a violation |
| A text operation of 1,048,576 code units, and one of 1,048,577 | Within the limit, and a violation |
| An attribute value of 4,194,305 code units | Violation |
| A `{ resource }` attribute value | Within the limit whatever the handle's length |
| Every record kind, built with each optional field left out | `JSON.parse(JSON.stringify(record))` deep-equals it |
| `const s: AbortSignalLike = new AbortController().signal` | Typechecks (the test project has Node types) |
| `AbortSignal` named in `packages/core/src` | `tsc -p tsconfig.json` fails; tried by hand and recorded in the pull request |
| A record with `data: Uint8Array` | Does not typecheck as a `CaptureRecord` (`@ts-expect-error` in `types.test.ts`) |
| `{ cookies: 'off', javascript: false }` as `CaptureOptions` | Typechecks; `{ cookies: 'on' }` does not |
| `ERROR_CODES` | Still the eight codes of plan section 5.4; `UNSUPPORTED_OPTION` is among them |

## Acceptance criteria

- `@packmein/core` exports the names above and nothing else new.
- `pnpm --filter @packmein/core build` emits declarations for all of them, and `check-core-references` and the `document` and `process` typecheck failures from B1 still hold.
- `knip` reports nothing, and no `import` of a browser or Node module appears in `packages/core/src`.
- The README no longer says the package holds only error types.

## Tests

`node:test`, run on Node and Bun, no browser. `limits.test.ts`: the boundary pairs above. `records.test.ts`: one record of each kind, the JSON round trip, and a stream in the documented order (a literal list that later todos can copy). `types.test.ts`: `satisfies` and `@ts-expect-error` lines for the type edge cases, inside one `test()` that asserts nothing at run time, so that `typecheck` is the check. `options.test.ts`: `OPTION_DEFAULTS` equals the values in plan section 5.3 and has no key beyond the seven. At least 12 cases in all.

## Verification

```sh
pnpm --filter @packmein/core build
pnpm exec knip
make ci
```

## Docs to update

`packages/core/README.md` and the plan, section 9.2 (the row 8 link). `docs/agents/layout.md` needs no change.

## Risks and open questions

- **No changeset (proposal).** The change is visible to users of `@packmein/core`, so a changeset would be usual. Adding one makes the next version pull request carry an engine-less core to npm. This todo adds none; the owner decides when core's new types ship. Question for the owner: add a changeset here, or wait until B9c?
- **The record shapes are ours.** The plan gives the record kinds but no fields. Any field here may change in a later todo, as long as that todo changes the type, the walker and the packer together.
- **Stylesheets as text segments.** `StylesheetRecord` follows E4 (CSS as text segments and handles). Whether the walker sends rule text or computed styles is decided in the first todo of row 11. If it chooses computed styles, that todo changes this type.
- **No error code for "page too large".** E4 says a page over a limit must fail with a named reason and release nothing. The eight codes have none. Proposal for [B9c](B9c-spooling-packer.md) and [B10](B10-page-walker-and-bundle.md): throw `INVALID_INPUT` with the limit in the message. Question for the owner: add a ninth code, or accept this?
- **Limits come from the Workers table of E4.** `nodes: 100_000` and the 1 MiB text limit are E4's recommendations for Workers, which D18 keeps provisional; E4 says Node and Bun "can allow more". B9c and B10 apply them on every route as a proposal. Question for the owner: one set of limits for all routes, or one per route?
- **Default `timeouts` and `limits` are not in the plan.** `OPTION_DEFAULTS` leaves them out on purpose. They must be decided before a route enforces them; B9c and B10 work without defaults and say so.
- **Where `sha256` comes from.** `ResourceRecord.sha256` is optional because core cannot name `crypto` and has no hash of its own. Question: does the host hash while it reads (proposal), or does core carry a small SHA-256 (about 60 lines, would need its own tests)?
- **`Report.stopReason` and `Report.route`** stay free-form strings, as in the plan. A fixed list would help callers; none is decided.
- **Closed shadow roots in records.** `ShadowOp.mode` keeps the page's mode, but the packer always writes `open` (E2 rule: never emit a closed root). Whether that deserves a loss entry is undecided; [B9b](B9b-serializer-shadow-and-frames.md) proposes none.

## Definition of done

- [x] Claimed: first commit moved this file `ready/` -> `ongoing/`
- [x] Follows the applicable guidelines
- [x] Both `/code-review` rounds run per `AGENTS.md`; findings and fixes in commit messages
- [x] `/write-readable-code` run if code changed; findings fixed or explained, listed in commit messages
- [x] Prose drafted with `/writing` and reviewed with `/writing-review`
- [x] `make check` and `make test` green
- [x] Moved `ongoing/` -> `done/` in the last work commit; plan updated; Implementation Record added

## Implementation Record

Done 2026-12-05.

- **Built:** in `packages/core/src`, `limits.ts` (`RECORD_LIMITS`, `boundsViolation`), `records.ts`, `options.ts` (`AbortSignalLike`, `CaptureOptions`, `OPTION_DEFAULTS`), `report.ts` (`Report`, `ReportResource`, `Loss`, `LOSS_CODES`) and `hooks.ts`; every name is re-exported from `index.ts`. Tests in `test/limits.test.ts`, `records.test.ts`, `types.test.ts` and `options.test.ts` (17 cases in all with the existing ones; they pass on Node and Bun). The shapes are the todo's, which match plan sections 5.3 and 5.4. `README.md` and `description` of `@packmein/core` say what the package holds.
- **Checks:** `make ci` passed on the commits before the last review fixes; the last small fixes were rechecked by typecheck, tests, biome, knip and jscpd. Naming `AbortSignal` in `packages/core/src` makes `tsc -p tsconfig.json` fail with TS2304 (tried by hand). `knip` reports nothing.
- **Deviations:**
  - The branch is `feat/b8-core-types`, not the one the todo names.
  - `boundsViolation` also checks the attribute values inside element operations, and reports an item of an unknown kind with a message (`unknown item kind ...`) instead of passing it. A `never`-typed default makes a new item kind fail to compile until it has a branch.
  - The todo's docs list did not name the root `README.md` and `AGENTS.md`; both said the core holds only error types, so they were updated.
  - No changeset, as the todo proposes. The repo's rule is "a change that users should see adds a changeset", with no check that enforces it; the new types are visible to users of the published `@packmein/core` (0.0.3), so the owner should decide.
- **Review:** the first Opus review found a `boundsViolation` that let a new item kind pass, untested url and media boundaries and a weak stream test; fixed. The readability review found an inline stylesheet branch, a repeated message, and uneven comments; fixed in a separate commit, except renaming `attributeLength` (the todo and B10 use that name). The second Opus review found that the `never` default returned the item itself at run time, tests that never put the oversize item after a valid one, and no guard in `nodeOpViolation`; fixed.
- **Still open (owner):**
  - Whether and when core's new types ship (a changeset).
  - A ninth error code for "page too large", or `INVALID_INPUT`.
  - One set of limits for all routes, or one per route.
  - Defaults for `timeouts` and `limits`.
  - Where `sha256` comes from.
  - Free-form `stopReason` and `route`.
  - Whether a closed shadow root gets a loss entry.
  - `OPTION_DEFAULTS` keeps the todo's `Readonly<Pick<...>>` type, so each default reads as possibly `undefined` and the object is not frozen; `Required` and `Object.freeze` would fix both.
  - `boundsViolation` does not check `ElementState` `value` text, tag and attribute names, `mediaType` or `via`; `RECORD_LIMITS.nodes` is for the packer to enforce.
