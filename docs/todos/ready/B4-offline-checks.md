# B4: Open saved files offline and fail on any request, script or planted secret

| Field | Value |
|---|---|
| ID | `B4` |
| Status | `ready` |
| Plan | [packmein v1](../../plans/packmein-v1.md), sections 7.1, 7.3 and 9.2 |
| Depends on | B3 |
| ADRs | [0002](../../decisions/0002-mit-clean-implementation.md), [0004](../../decisions/0004-split-packages-under-packmein-scope.md) |
| Branch | `test/b4-offline-checks` |
| PR title | `test(harness): check saved files offline for requests, scripts and secrets` |
| Size | L (split into B4a, static scan, and B4b, browser run, before starting) |
| PR | — |

## Goal

Given a saved file, report every remote reference, network attempt, executed script and planted secret.

## Context

- [Offline output](../../research/capture-engine/offline-output.md): which signals miss which cases, and the allowed reference forms.
- [Hostile round trip](../../research/capture-engine/hostile-round-trip.md): hostile inputs to plant.
- [Plan](../../plans/packmein-v1.md), section 7.1.

## Scope

**In scope:** static scan, sinkhole, browser opening in Chromium, hand-written correct and faulty files.

**Out of scope:** fidelity measures (B5) and the packer.

## Target files

| File | Change |
|---|---|
| `packages/harness/src/scan.ts` | (new) `scanFile(bytes): Finding[]` |
| `packages/harness/src/sinkhole.ts` | (new) records bare TCP and TLS connections |
| `packages/harness/src/open-offline.ts` | (new) `checkOffline(path, { secrets }): Promise<Finding[]>` |
| `packages/harness/files/correct/, files/faulty/` | (new) hand-written files, each fault named |
| `packages/harness/test/scan.test.ts, offline.test.ts` | (new) |
| `.github/workflows/ci.yml` | install the pinned Chromium for `playwright-core` |

## Steps

- [ ] Treat the static scan as the main gate: only `data:`, fragments and `about:srcdoc#id` may load; ordinary link addresses are allowed.
- [ ] Do not let `scanFile` rely on a `parse5` tree; name the parser it uses in the pull request.
- [ ] When splitting, make B4b depend on B4a, and point every `Depends on` that names B4 at B4b.
- [ ] Open files from disk in a temporary profile, with all other hosts resolving to the sinkhole.
- [ ] Disable sandboxed-frame isolation so frame requests are visible.
- [ ] Collect console policy messages and the browser's resolver log.
- [ ] Plant every fault at top level, inside a sandboxed `srcdoc` frame and inside a shadow template.

## Edge cases (must be covered)

| Input | Expected |
|---|---|
| Remote image that the file's policy blocks | Fails |
| `preconnect`, `dns-prefetch`, refresh tag, remote `srcset` | Fails |
| Script, event handler or `javascript:` address, including inside `srcdoc` | Fails |
| Planted secret in text, an attribute or percent-encoded in an address | Fails |
| Reference placed before the policy tag | Fails |
| E2's `<select>` inputs, the ISO-2022-JP file, a closed shadow root, both E4 inputs | Fail, by the scan or the browser run |
| A correct file with ordinary links | Passes |

## Acceptance criteria

Every correct file passes and every faulty file fails for its named reason.

## Tests

At least one case for each edge case, offline.

## Verification

```sh
make ci
```

## Docs to update

`docs/agents/commands.md`, `docs/agents/layout.md` and `AGENTS.md` where commands or folders change.

## Risks and open questions

Firefox and WebKit runs are [B6](B6-firefox-and-webkit.md). Name lookups may not be observable on CI; record what was not checked.

## Definition of done

- [ ] Claimed: first commit moved this file `ready/` -> `ongoing/`
- [ ] Follows the applicable guidelines
- [ ] Both `/code-review` rounds run per `AGENTS.md`; findings and fixes in commit messages
- [ ] `/write-readable-code` run if code changed; findings fixed or explained, listed in commit messages
- [ ] Prose drafted with `/writing` and reviewed with `/writing-review`
- [ ] `make check` and `make test` green
- [ ] Moved `ongoing/` -> `done/` in the last work commit; plan updated; Implementation Record added
