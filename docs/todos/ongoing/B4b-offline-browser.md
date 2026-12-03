# B4b: Open saved files offline and fail on any request or name lookup

| Field | Value |
|---|---|
| ID | `B4b` |
| Status | `ongoing` |
| Plan | [packmein v1](../../plans/packmein-v1.md), sections 7.1, 7.3 and 9.2 |
| Depends on | B4a |
| ADRs | [0002](../../decisions/0002-mit-clean-implementation.md), [0004](../../decisions/0004-split-packages-under-packmein-scope.md) |
| Branch | `test/b4b-offline-browser` |
| PR title | `test(harness): open saved files offline and fail on requests and lookups` |
| Size | M (200-400) |
| PR | — |

## Goal

Open a saved file offline in headless Chrome and report every connection, request and name lookup it attempts.

## Context

- [Offline output](../../research/capture-engine/offline-output.md): which signals miss which cases.
- [Static scan](../done/B4a-static-scan.md): what it left to a browser run.
- [Plan](../../plans/packmein-v1.md), section 7.1.

## Scope

**In scope:** sinkhole, an isolated Chrome with a temporary profile, and network attempts.

**Out of scope:** script runs, planted secrets and the planted faults in the browser ([B4c](../ready/B4c-browser-scripts-secrets.md)), fidelity measures (B5) and the packer.

Split from one todo on 2026-12-03, before building, to keep each pull request near the size limit.

## Target files

| File | Change |
|---|---|
| `packages/harness/src/sinkhole.ts` | (new) records every connection, bare TCP and TLS included |
| `packages/harness/src/chrome.ts` | (new) starts an isolated headless Chrome and stops its process group |
| `packages/harness/src/open-offline.ts` | (new) `checkOffline(path): Promise<Finding[]>` |
| `packages/harness/test/offline.test.ts` | (new) |

## Steps

- [ ] Show that the browser cannot reach past the sinkhole before opening a faulty file.
- [ ] Open files from disk in a temporary profile, with every host sent to the sinkhole.
- [ ] Disable sandboxed-frame isolation so frame requests are visible.
- [ ] Collect console policy messages and the browser's resolver log.
- [ ] Leave no browser process or profile behind, after failures and time limits too.

## Edge cases (must be covered)

| Input | Expected |
|---|---|
| Remote image that the file's policy blocks | Fails |
| `preconnect`, `dns-prefetch`, refresh tag, remote `srcset` | Fails |
| Reference placed before the policy tag | Fails |
| The same references inside a sandboxed `srcdoc` frame | Fail, or recorded as not observable |
| A correct file with ordinary links | Passes |
| A browser that stops answering | Fails within a time limit, and its processes end |

## Acceptance criteria

Every correct file passes, and each file with a remote reference fails for a network reason or has its gap recorded.

## Tests

`node:test`, offline; at least one case for each edge case.

## Verification

```sh
make ci
```

## Docs to update

`docs/agents/commands.md`, `docs/agents/layout.md` and `AGENTS.md` where commands or folders change.

## Risks and open questions

Firefox and WebKit runs are [B6](../ready/B6-firefox-and-webkit.md). Name lookups may not be observable on CI; record what was not checked.

## Definition of done

- [x] Claimed: first commit moved this file `ready/` -> `ongoing/`
- [ ] Follows the applicable guidelines
- [ ] Both `/code-review` rounds run per `AGENTS.md`; findings and fixes in commit messages
- [ ] `/write-readable-code` run if code changed; findings fixed or explained, listed in commit messages
- [ ] Prose drafted with `/writing` and reviewed with `/writing-review`
- [ ] `make check` and `make test` green
- [ ] Moved `ongoing/` -> `done/` in the last work commit; plan updated; Implementation Record added
