# B4a: Scan saved files for scripts, remote references and planted secrets

| Field | Value |
|---|---|
| ID | `B4a` |
| Status | `done` |
| Plan | [packmein v1](../../plans/packmein-v1.md), sections 7.1, 7.3 and 9.2 |
| Depends on | B3 |
| ADRs | [0002](../../decisions/0002-mit-clean-implementation.md), [0004](../../decisions/0004-split-packages-under-packmein-scope.md) |
| Branch | `test/b4a-static-scan` |
| PR title | `test(harness): scan saved files for scripts, remote references and secrets` |
| Size | L (planned as M; not split) |
| PR | [#13](https://github.com/permpress/packmein/pull/13) |

## Goal

Given the bytes of a saved file, report every script, remote reference and planted secret that can be read without a browser.

## Context

- [Offline output](../../research/capture-engine/offline-output.md): which signals miss which cases, and the allowed reference forms.
- [Hostile round trip](../../research/capture-engine/hostile-round-trip.md): hostile inputs to plant.
- [Large page memory](../../research/capture-engine/large-page-memory.md): two inputs that hid a handler.
- [Plan](../../plans/packmein-v1.md), section 7.1.

## Scope

**In scope:** static scan, hand-written correct and faulty files.

**Out of scope:** sinkhole and browser opening ([B4b](../ongoing/B4b-offline-browser.md)), fidelity measures (B5) and the packer.

## Target files

| File | Change |
|---|---|
| `packages/harness/src/scan.ts` | (new) `scanFile(bytes): Finding[]` |
| `packages/harness/files/correct/, files/faulty/` | (new) hand-written files, each fault named |
| `packages/harness/test/scan.test.ts` | (new) |

## Steps

- [x] Treat the static scan as the main gate: only `data:`, fragments and `about:srcdoc#id` may load; ordinary link addresses are allowed.
- [x] Do not let `scanFile` rely on a `parse5` tree; name the parser it uses in the pull request.
- [x] Report unreadable or unexpected input as a finding.
- [x] Plant every fault at top level, inside a sandboxed `srcdoc` frame and inside a shadow template.

## Edge cases (must be covered)

| Input | Expected |
|---|---|
| Remote image that the file's policy blocks | Fails |
| `preconnect`, `dns-prefetch`, refresh tag, remote `srcset` | Fails |
| Script, event handler or `javascript:` address, including inside `srcdoc` | Fails |
| Planted secret in text, an attribute or percent-encoded in an address | Fails |
| Reference placed before the policy tag | Fails |
| E2's `<select>` inputs, the ISO-2022-JP file, a closed shadow root, both E4 inputs | Fail |
| A correct file with ordinary links | Passes |

## Acceptance criteria

Every correct file passes and every faulty file fails for its named reason.

## Tests

`node:test`, offline; at least one case for each edge case.

## Verification

```sh
make ci
```

## Docs to update

`docs/agents/layout.md` and `AGENTS.md` where folders change.

## Risks and open questions

A static scan does not observe a browser. B4b records what a browser adds.

## Definition of done

- [x] Claimed: first commit moved this file `ready/` -> `ongoing/`
- [ ] Follows the applicable guidelines (not met: size, see the Implementation Record)
- [x] Both `/code-review` rounds run per `AGENTS.md`; findings and fixes in commit messages
- [x] Prose drafted with `/writing` and reviewed with `/writing-review`
- [x] `make check` and `make test` green
- [x] Moved `ongoing/` -> `done/` in the last work commit; plan updated; Implementation Record added

## Implementation Record (2026-12-03)

- **Built:** `scanFile`, a correct file, two whole faulty files, and `files/faulty/planted.json`. The test plants each fault from that list at the top level, in a sandboxed `srcdoc` frame and in a shadow template.
- **Parser:** the scan reads tags with its own small tokenizer and decodes only a few character references. It accepts a plain form of HTML and reports everything else. Elements whose content a browser may read as text or as markup must close before the next `<`.
- **Strictness:** comments, unquoted values, relative addresses, SVG animation and `object` are findings. So are `link` relations other than `stylesheet` and `icon`, frames without `sandbox=""`, and a second `charset` attribute in one document. A serializer has to write the plain form to pass.
- **Frames:** a bare `#id` in any address attribute fails, because WebKit resolves such a link against the parent file. Only links were seen to do so; the rule covers the other attributes to be safe. An SVG `use` element in a frame therefore has to write `about:srcdoc#id`, untried in a browser. CSS `url(#id)` stays allowed.
- **Lookups:** a document or frame with web links must turn name lookups off in its head.
- **Policy cases:** a remote image that the policy blocks and a reference before the policy tag fail because any remote reference fails. The scan never reads the policy.
- **Deviations:** `scanFile` takes the planted secrets as an optional second argument. Faults to plant live in one JSON file, not one file each. Biome skips `files/`, so a formatter cannot rewrite bytes under test. At roughly 1,100 changed lines, the change is far past size M and the limit of about 400. The scan alone is about 600 lines; tests, hand-written files and the todo split make up the rest.
- **Rebuilt inputs:** the E2 and E4 inputs and the ISO-2022-JP file are written from the descriptions on the result pages. No browser has shown that these copies run code.
- **Left to the browser run:** whether a file connects (including bare `preconnect` connections), looks up names, logs policy messages or runs code, and whether the correct file renders. Firefox and WebKit differences stay with B6.
- **Limits of the scan:** the secret search misses compressed bytes, such as WOFF2 fonts, and other encodings, such as base64 inside an address. In CSS, it joins only strings that stand side by side, or apart by `no-open-quote` or `no-close-quote`. It misses text assembled in other ways, such as with `var()`, `attr()` or counters. Binary `data:` content is not checked against its declared type. The scan does not require a content security policy.
- **Branch:** `main` moved during the work and was merged in, not rebased, to avoid a force-push; the squash merge removes that commit.
- **Reviews:** a `/code-review high` with Opus reviewers, a `/write-readable-code` review and a second, medium `/code-review` have run. Their findings are fixed, and commit messages list the fixes. No third code review follows. The writing review then split dense passages and restated decision D19.
