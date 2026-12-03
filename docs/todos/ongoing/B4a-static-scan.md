# B4a: Scan saved files for scripts, remote references and planted secrets

| Field | Value |
|---|---|
| ID | `B4a` |
| Status | `ongoing` |
| Plan | [packmein v1](../../plans/packmein-v1.md), sections 7.1, 7.3 and 9.2 |
| Depends on | B3 |
| ADRs | [0002](../../decisions/0002-mit-clean-implementation.md), [0004](../../decisions/0004-split-packages-under-packmein-scope.md) |
| Branch | `test/b4a-static-scan` |
| PR title | `test(harness): scan saved files for scripts, remote references and secrets` |
| Size | M (200-400) |
| PR | — |

## Goal

Given the bytes of a saved file, report every script, remote reference and planted secret that can be read without a browser.

## Context

- [Offline output](../../research/capture-engine/offline-output.md): which signals miss which cases, and the allowed reference forms.
- [Hostile round trip](../../research/capture-engine/hostile-round-trip.md): hostile inputs to plant.
- [Large page memory](../../research/capture-engine/large-page-memory.md): two inputs that hid a handler.
- [Plan](../../plans/packmein-v1.md), section 7.1.

## Scope

**In scope:** static scan, hand-written correct and faulty files.

**Out of scope:** sinkhole and browser opening ([B4b](../ready/B4b-offline-browser.md)), fidelity measures (B5) and the packer.

## Target files

| File | Change |
|---|---|
| `packages/harness/src/scan.ts` | (new) `scanFile(bytes): Finding[]` |
| `packages/harness/files/correct/, files/faulty/` | (new) hand-written files, each fault named |
| `packages/harness/test/scan.test.ts` | (new) |

## Steps

- [ ] Treat the static scan as the main gate: only `data:`, fragments and `about:srcdoc#id` may load; ordinary link addresses are allowed.
- [ ] Do not let `scanFile` rely on a `parse5` tree; name the parser it uses in the pull request.
- [ ] Report unreadable or unexpected input as a finding.
- [ ] Plant every fault at top level, inside a sandboxed `srcdoc` frame and inside a shadow template.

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
- [ ] Follows the applicable guidelines
- [ ] `/code-review` run per `AGENTS.md`; findings and fixes in commit messages
- [ ] `/writing-review` run on any prose
- [ ] `make check` and `make test` green
- [ ] Moved `ongoing/` -> `done/` in the last work commit; plan updated; Implementation Record added
