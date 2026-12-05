# B10: Walk a live page into records and inject the bundle

| Field | Value |
|---|---|
| ID | `B10` |
| Status | `ready` |
| Plan | [packmein v1](../../plans/packmein-v1.md), sections 5.1, 5.3, 6, 7 and 9.2 (row 10) |
| Depends on | B9c, B9d, B9e |
| ADRs | [0004](../../decisions/0004-split-packages-under-packmein-scope.md) |
| Branch | `feat/b10-page-walker-and-bundle` |
| PR title | `feat(browser): walk a page into records and build the injected bundle` |
| Size | M (planned 350 to 400 lines without the generated bundle) |
| PR | — |

## Goal

Make the first fixture pass end to end. The walker reads the live `text` fixture in one synchronous copy and emits records; the packer and the browser verifier turn them into a file; that file scores the same as the fixture's hand-written `saved.html` on every harness measure and passes the offline check. The same code is built into one script that a host can inject into a page.

## Context

- Plan section 5.1: one synchronous copy of live state; hooks the host supplies; closed shadow roots resolved before the copy. Section 5.3: `snapshot(document, options)` in `@packmein/browser`, and the option table (what a page cannot do).
- Plan section 6: the injected script is "esbuild bundle in a generated string module"; rolldown is the alternative.
- [B8](B8-record-and-report-types.md), [B9c](B9c-spooling-packer.md), [B9d](B9d-browser-verifier.md): the types, the packer and the verifier. B9d created the private `@packmein/browser` package and `evaluateInChrome`.
- [E2 result](../../research/capture-engine/hostile-round-trip.md): "Read the DOM through saved prototype getters" (controls named like DOM properties made the first version drop a whole form); the serializer cannot see a closed shadow root from page script; page code that replaces built-in functions before the serializer runs was not tested.
- `packages/harness/fixtures/text/` (`page.html`, `saved.html`, `fixture.json`), `src/compare.ts`, `src/thresholds.ts`, `src/reference.ts`, `src/boxes.ts`, `src/pixels.ts`, `src/state.ts`, `src/resources.ts`, `src/cost.ts`: the measures. Nothing here changes them.

## Scope

**In scope:** `walk` for documents, elements, text and attributes of the light tree; `snapshot`; the option check of the page route; the bundle and its build; the hook types that need a DOM type; the first end-to-end test.

**Out of scope, one todo each in row 11 (written after this one fixes the walker's shape):** stylesheets and computed styles; resources and their fetching (`fetchResource` hook); open and closed shadow trees (the `closedShadowRoot` hook is only typed here); form and canvas state and secrets; frames (`captureFrame` hook is only typed here); scrolling; lazy content.

## Target files

| File | Change |
|---|---|
| `packages/browser/src/walk.ts` | (new) `walk`, `saveGetters` |
| `packages/browser/src/snapshot.ts` | (new) `snapshot`, `unsupportedInPage` |
| `packages/browser/src/hooks.ts` | (new) the DOM-typed hooks |
| `packages/browser/src/inject.ts` | (new) entry of the bundle: sets `globalThis.__packmein` |
| `packages/browser/scripts/bundle.mjs` | (new) builds the bundle string with esbuild |
| `packages/browser/src/generated/injected.ts` | (new, generated, committed) `export const INJECTED_SCRIPT: string` |
| `packages/browser/src/index.ts` | re-export `walk`, `snapshot`, `INJECTED_SCRIPT` and the hook types |
| `packages/browser/package.json` | `devDependencies: { "esbuild": "<exact version, at least 7 days old>" }`; script `bundle` |
| `packages/browser/test/bundle.test.ts`, `unsupported.test.ts` | (new) the committed bundle equals a fresh build; the option check |
| `packages/harness/test/snapshot-text.test.ts` | (new) the first end-to-end test |
| `knip.json` | add `packages/browser/src/inject.ts` and `packages/browser/scripts/bundle.mjs` to the entry files (esbuild's API call is invisible to knip) |
| `pnpm-workspace.yaml`, `pnpm-lock.yaml`, `biome.json`, `.jscpd.json` | as the steps below find necessary |
| `docs/agents/layout.md`, `docs/agents/commands.md`, `packages/browser/README.md` | document the package, the bundle script and the end-to-end test |

## The exported names

Shapes are proposals.

```ts
// walk.ts
export interface WalkOptions { limits?: CaptureOptions['limits'] }
export interface WalkResult { records: CaptureRecord[]; losses: Loss[] }
/** One synchronous copy; returns records in the order B8 documents. Never awaits, never mutates. */
export function walk(document: Document, options?: WalkOptions): WalkResult

// snapshot.ts
export interface SnapshotResult { bytes: Uint8Array; report: Report }
export function snapshot(document: Document, options?: CaptureOptions): Promise<SnapshotResult>
export function unsupportedInPage(options: CaptureOptions): string[]   // names of options a page cannot honor

// hooks.ts: the hooks of plan section 5.1 that need a DOM type; the other two are in core (B8)
export type ClosedShadowRootOf = (host: Element) => ShadowRoot | null     // synchronous: resolved before the copy
export type ElementToImage = (element: Element) => Promise<{ mediaType: string; chunks: AsyncIterable<Uint8Array> } | undefined>
export interface SnapshotHooks extends CaptureHooks { closedShadowRoot?: ClosedShadowRootOf; elementImage?: ElementToImage }

// inject.ts, after the bundle runs: globalThis.__packmein
interface Injected {
  walk(optionsJson: string): WalkResult
  run(optionsJson: string): Promise<{ chunks: string[]; report: Report }>   // output as base64 chunks of at most 8 MiB raw
}
```

The hooks are types only in this todo. `snapshot` takes no hooks yet, because a parameter that nothing reads would be an option that is ignored. The first todo that uses a hook adds it to `snapshot` and to `walk`. Knip sees the types through `src/index.ts`; `types.test.ts`-style `satisfies` lines in `unsupported.test.ts` exercise them.

## What `walk` does

- Reads `document.documentElement` and below in document order. Ids count from 1 per frame; the document is 0. Emits one `frame` record (`frame: 0`, `url: document.URL`, `compatMode` mapped from `document.compatMode`), then `nodes` records of at most `RECORD_LIMITS.opsPerBatch` operations.
- Element: `namespace` from `namespaceURI` (`html`, `svg`, `math`; any other namespace throws `INVALID_INPUT`), `name` as `localName`, every attribute in order as `{ name, namespace?, value }` with the raw value. The walker judges nothing; the serializer applies the rules, so one place holds them. One exception, so that relative links survive (plan 5.7: ordinary links stay): for `href` on `a` and `area`, the value is the resolved address from the saved `HTMLAnchorElement` or `HTMLAreaElement` `href` getter, except that a raw value starting with `#` is kept as written, so fragment links stay fragments.
- A host with an open shadow root (`shadowRoot` not null) is recorded without it and adds the loss `shadow-root-dropped` (append the code to `LOSS_CODES`), so the report is not `complete` while content is missing. Closed roots cannot be seen and are not reported (E2; the hook arrives with the shadow todo).
- Text: `Text` nodes only. Comments, processing instructions and CDATA are skipped. A document whose `contentType` is not `text/html`, or whose root is not `html`, throws `INVALID_INPUT`.
- Limits: more element and text nodes than `limits.nodes ?? RECORD_LIMITS.nodes`, a text over `textLength` or an attribute value over `attributeLength` throws `INVALID_INPUT` naming the limit (proposal, see B8).
- Form controls (proposal, until the forms todo): the `value` attribute of every `input`, and the text children of `textarea`, are never recorded. Typed text is not read, and the secrets rules of plan 5.6 for form state are not met yet. The text fixture has no form.
- **Saved getters.** `saveGetters()` is idempotent and reads the property descriptors once. `inject.ts` calls it the moment the bundle runs, and `walk` calls it if nothing has (never at module load, because `Node` does not exist in Node or Bun and tests and `smoke` import the package there). It reads the property descriptors of `Node.prototype` (`firstChild`, `nextSibling`, `nodeType`), `Element.prototype` (`localName`, `namespaceURI`, `attributes`), `Attr.prototype` (`name`, `value`, `namespaceURI`), `CharacterData.prototype` (`data`) and `HTMLAnchorElement.prototype` and `HTMLAreaElement.prototype` (`href`); `walk` calls them with `Reflect.apply`, never through the page object's own properties. This follows E2's rule. It protects against a page that changes an element's properties; it does not protect against a page that replaced the prototype getters **before** the bundle ran (see the open questions).

## `snapshot` and the page route's options

`snapshot(document, options)` checks the signal (`ABORTED` if already aborted), calls `unsupportedInPage` and throws `PackmeinError('UNSUPPORTED_OPTION', names)` when it is not empty, then runs `walk`, then `pack` (B9c, passing the walker's `losses` as `losses`) with `verify: verifyBytes` (B9d), a sink that collects bytes, and `route: 'page'`. It returns the collected bytes and the report. `unsupportedInPage` follows the plan's table, and where the table is silent it follows the rule "a route raises `UNSUPPORTED_OPTION` rather than ignoring an option". **The entries marked proposal are ours:**

| Option | In a page |
|---|---|
| `javascript: false` | Unsupported (plan) |
| `cookies: 'off'`, `{ file }`, `{ profile }` | Unsupported (plan) |
| `cookies: 'isolated'` given explicitly | Unsupported (proposal: a page uses its own cookies; only leaving it out is honest) |
| `scroll: true` | Unsupported in this todo (the plan allows it as an opt-in; scrolling is a later todo) |
| `viewport` | Unsupported (proposal: a page cannot resize itself) |
| `timeouts` | Unsupported (proposal: nothing waits yet) |
| `allowPrivateNetwork: true` | Unsupported (proposal: the page's own network rules apply) |
| `formText: true` | Unsupported until the forms todo reads typed text (it would otherwise be ignored) |
| `media`, `fonts`, `limits`, `signal`, `formText: false` | Accepted |

The injected `run(optionsJson)` parses the JSON (a `signal` cannot cross it), calls `snapshot(document, options)` and returns the bytes as base64 strings of at most 8 MiB raw each (E6: messages up to 31 MiB pass, and chunks of 8 MiB or less are the advice), plus the report.

## The bundle

- `scripts/bundle.mjs` calls esbuild's API with `absWorkingDir` set to the package folder (esbuild writes source paths into comments, and the test and the script run from different folders): entry `src/inject.ts` (which imports `./walk.ts` and `./snapshot.ts` directly and **never `index.ts`**, which re-exports the bundle and would embed its previous self), `bundle: true`, `format: 'iife'`, `platform: 'browser'`, `target: 'es2024'`, `minify: false`, `write: false`. It writes `src/generated/injected.ts` as `export const INJECTED_SCRIPT = <JSON string of the output>` with a header comment saying "generated by scripts/bundle.mjs, do not edit". The bundle contains core and the browser package, nothing from Node.
- The file is **committed**, and `test/bundle.test.ts` runs the build in memory and fails if the committed text differs, as the harness already does for fixture assets (`pnpm --filter @packmein/harness assets`). Committing it avoids a missing file: B9d makes `check-code` build before it typechecks, but a gitignored module would still be absent on a clean clone until `bundle` ran. The `bundle` script rewrites it.
- `packages/browser/package.json` scripts: `"bundle": "node scripts/bundle.mjs"`. `build` stays `tsc`. Biome and jscpd skip `src/generated/` (`biome.json` `files.includes`, `.jscpd.json` `ignore`); knip sees the file through `src/index.ts`.
- **esbuild** is named by the plan and is not yet in the repository. Before adding it: check its license (MIT) and those of its `@esbuild/*` platform packages with `scripts/check-licenses.mjs`, use an exact version at least seven days old (`pnpm-workspace.yaml` enforces this), and run `pnpm install`. Try it without approving any build script first: esbuild takes its binary from an optional `@esbuild/*` package, so its install script may not be needed (unverified). If pnpm 12 blocks the install, read pnpm's current documentation for the setting that approves it and ask the owner before changing `pnpm-workspace.yaml`. If either check fails, the plan's alternative is rolldown; record why in the pull request.

## Steps

- [ ] Add the dependency, approve its build script if pnpm asks, and see `make ci` still pass with the empty bundle.
- [ ] Write `walk.ts` and the saved getters.
- [ ] Write `hooks.ts`, `snapshot.ts` and `inject.ts`.
- [ ] Write `scripts/bundle.mjs`, generate the file, and add the Biome and jscpd exclusions.
- [ ] Write the two unit test files.
- [ ] Write the end-to-end test below.
- [ ] Update the layout, commands and README docs.

## The end-to-end test

`packages/harness/test/snapshot-text.test.ts`, `BROWSER_TEST` options:

1. Start the fixture server; call `evaluateInChrome([INJECTED_SCRIPT, "__packmein.run('{}')"], { url: `${origins[0]}/text/page.html`, localOrigins: origins })` (B9d), so the page is opened in the isolated Chrome that reaches only the fixture origins.
2. Join the base64 chunks into bytes and write them to a temporary file.
3. Assert `checkOffline(file)` returns `[]`.
4. With the harness's own functions, read both the new file and `fixtures/text/saved.html`: text (`readSavedText` against `readLiveText`, `compare`), resources and styles (`readSavedResources`, `compareResources`), boxes, pixels, state, and size. Assert that each score of the new file passes the `FIXTURE_*` thresholds and **equals** the score of the hand-written file.
5. Assert the report: `status: 'complete'`, `route: 'page'`, `resources: []`, and `losses` equal to `routes.page.losses` of `fixture.json` (`[]`).

Further tests (same file or neighbours):

- `__packmein.walk` returns an array and not a promise, and the page's HTML and a `MutationObserver` record list are unchanged by it (one synchronous copy that mutates nothing).
- A page script that, after injection, replaces `Node.prototype.firstChild` and an element's own `attributes` property: the walk is unchanged.
- A page with a form control named `id`, `attributes` or `children`: the records still hold the whole form (E2's clobbering case).

## Edge cases (must be covered)

| Input | Expected |
|---|---|
| Text fixture | Passes as the test above says |
| `snapshot(document, { javascript: false })`, `{ cookies: 'off' }`, `{ scroll: true }`, `{ viewport: … }`, `{ timeouts: {} }` | `UNSUPPORTED_OPTION`, message names each option |
| `snapshot` with an aborted `signal` | `ABORTED`, nothing walked |
| A document with no `body` | Records hold `html` and `head`; the serializer writes an empty body |
| A document served as `text/xml` or with a non-`html` root | `INVALID_INPUT` |
| More nodes than `limits.nodes` (set to 5), and a 1,048,577-unit text node | `INVALID_INPUT` naming the limit; nothing released |
| An element in a namespace other than HTML, SVG or MathML | `INVALID_INPUT` |
| A page that mutates itself in a timer while `run` awaits packing | The records come from one instant: `walk` finishes before any await |
| `<input value="x">` | No `value` attribute in the records |
| `snapshot(document, { formText: true })` | `UNSUPPORTED_OPTION` |
| `a href="other.html"` and `a href="#t"` | Records hold the resolved address, and `#t` as written |
| `import '@packmein/browser'` in Node | No error (getters are saved on the first `walk`) |
| Comments, processing instructions and CDATA | Not in the records |
| `bundle.test.ts` after a source edit with no regenerated file | Fails with the command to run |
| `INJECTED_SCRIPT` evaluated twice in one page | Second run replaces `__packmein` without error |

## Acceptance criteria

The text fixture passes every harness measure and the offline check with a file made by the bundle, in the isolated Chrome. Its scores equal those of `saved.html`. The bundle is committed and matches a fresh build. `make ci` passes from a clean clone. No rule of the E2 serializer table is applied twice (the walker copies, the serializer judges).

## Tests

Unit tests with no DOM stay in `packages/browser/test` (the bundle test; `unsupportedInPage`, 8 cases). Everything that needs a DOM runs in the harness, because Bun and Node have none and the harness opens Chrome. At least 14 cases in all.

## Verification

```sh
pnpm --filter @packmein/browser bundle
git diff --exit-code packages/browser/src/generated
node --test packages/harness/test/snapshot-text.test.ts
make ci
```

## Docs to update

`docs/agents/layout.md`, `docs/agents/commands.md` (the `bundle` script), `packages/browser/README.md`, the plan's section 9.2 (the sentence about rows 11 onward) and section 6 if the build tool changes.

## Risks and open questions

- **Pristine DOM getters.** In a page, the bundle runs after the page's scripts, which may have replaced `Node.prototype` accessors. E2 did not test this. Options: save them when the bundle starts (this todo; the Chrome route can inject before page scripts, an in-page caller cannot); read them from a fresh `about:blank` frame's realm (adds a DOM node to the page and mutates it); or accept the limit and report it. Question for the owner: which, and must the in-page route defend against it at all?
  - **E10 result: recommended, awaiting owner.** [E10](../done/E10-clean-getters.md) ran that experiment (see the [results](../../research/capture-engine/clean-getters.md)): 66 hostile pages, three engines. Getters saved before page code, behind a frozen hook object, read the true tree on all 66 (every attack ran after the hook); saved late, 32 were wrong (28 flagged, 4 silent); the frame was poisoned by a page that listens for `load`. Our reading: first, save at an early hook behind a frozen object, called through `Reflect.apply` into null-prototype objects; second, on the Chrome route, run the walk in an isolated world, still with the saved getters (DOM clobbering was not tested there); third, for late injection, keep today's late save, add native-code and name checks and a frame comparison, and report `getters-replaced` and a `getters` field; do not build the frame as a source of truth. The change to this todo is the split of `inject.ts` into an early `install` and a `run`, a longer saved list, and the call and storage rules, as listed in the results page. **This todo stays as drafted until the owner decides.** Not tested: the packer in a poisoned realm, DOM clobbering, injection under CSP, extension worlds.
- **Which options a page honors.** Several rows of the option table are ours (explicit `'isolated'`, `viewport`, `timeouts`, `allowPrivateNetwork`). The owner may prefer to accept them and let them mean nothing; that would break the plan's "rather than ignoring" rule.
- **The page route returns bytes.** The plan names only `snapshot(document, options)`. Returning `{ bytes, report }` is a proposal; a `Blob` suits a page that downloads it, and a stream suits large output. The Chrome step may need a different handoff (E6: messages up to 31 MiB pass, so chunks of 8 MiB or less) and reuses `walk` and the bundle only.
- **Bundle committed or built.** Committing a generated file makes review noisy. The alternative (build in `typecheck`) changes `check-code` and conflicts with CI work in flight.
- **esbuild's install script and pnpm.** If pnpm blocks it, an owner decision on `pnpm-workspace.yaml` is needed; if its licenses fail the allow-list, rolldown is the plan's alternative.
- **Secrets before the forms todo.** The walker drops `input` values and `textarea` text when `formText` is false, but it does not yet know password, hidden, payment and one-time-code fields as plan 5.6 lists them. Until the forms todo, no real page should be saved with this route.
- **Row 11 is not written yet.** Its todos (styles, resources, shadow trees, forms and canvas, frames) depend on the shape that this walker fixes, so they are written after this todo is done.
- **First fixture only.** The text fixture has no styles, so equality of boxes and pixels says little about CSS. The `hidden` paragraph is kept with its `hidden` attribute: the hand-written file drops it, and both show no text for it.

## Definition of done

- [ ] Claimed: first commit moved this file `ready/` -> `ongoing/`
- [ ] Follows the applicable guidelines
- [ ] Both `/code-review` rounds run per `AGENTS.md`; findings and fixes in commit messages
- [ ] `/write-readable-code` run if code changed; findings fixed or explained, listed in commit messages
- [ ] Prose drafted with `/writing` and reviewed with `/writing-review`
- [ ] `make check` and `make test` green
- [ ] Moved `ongoing/` -> `done/` in the last work commit; plan updated; Implementation Record added
