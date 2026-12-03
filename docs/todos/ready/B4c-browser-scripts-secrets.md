# B4c: Fail saved files that run a script or show a planted secret in the browser

| Field | Value |
|---|---|
| ID | `B4c` |
| Status | `ready` |
| Plan | [packmein v1](../../plans/packmein-v1.md), sections 7.1, 7.3 and 9.2 |
| Depends on | B4b |
| ADRs | [0002](../../decisions/0002-mit-clean-implementation.md), [0004](../../decisions/0004-split-packages-under-packmein-scope.md) |
| Branch | `test/b4c-browser-scripts-secrets` |
| PR title | `test(harness): fail saved files on script runs and planted secrets` |
| Size | M (200-400) |
| PR | — |

## Goal

Add script runs and planted secrets to the offline browser run, join it with the static scan, and run every planted fault.

## Context

- [Hostile round trip](../../research/capture-engine/hostile-round-trip.md): hostile inputs to plant.
- [Static scan](../done/B4a-static-scan.md): the scan and the files it already judges.
- [B4b](../done/B4b-offline-browser.md): the isolated browser run, and what it cannot see.
- [Plan](../../plans/packmein-v1.md), section 7.1.

## Scope

**In scope:** script runs, planted secrets, and the correct and faulty files in the browser.

**Out of scope:** fidelity measures (B5) and the packer.

## Target files

| File | Change |
|---|---|
| `packages/harness/src/open-offline.ts` | `checkOffline(path, { secrets })` joins `scanFile` and the browser run |
| `packages/harness/files/` | add files that only a browser run needs |
| `packages/harness/test/offline.test.ts` | run the planted faults |

## Steps

- [ ] Combine the findings of `scanFile` with those of the browser run.
- [ ] Report script that Chrome runs; script that the file's policy blocks is already reported.
- [ ] Search what the browser shows and requests for the planted secrets.
- [ ] Open each fault in `files/faulty/planted.json` in the three positions that `scan.test.ts` builds; move that builder into `src/`, and use it in `offline.test.ts` in place of the copy of its frame wrapper there.

## Edge cases (must be covered)

| Input | Expected |
|---|---|
| Script, event handler or `javascript:` address, including inside `srcdoc` | Fails |
| Planted secret in text, an attribute or percent-encoded in an address | Fails |
| E2's `<select>` inputs, the ISO-2022-JP file, a closed shadow root, both E4 inputs | Fail, by the scan or the browser run |
| Unseen by the browser run: `dns-prefetch`; a refresh in a sandboxed frame or shadow template; a remote `srcset` candidate Chrome does not pick | Fails by the scan |
| Unseen: a manifest after the policy tag; an icon without a policy; a font in a shadow template; a sibling file framed in a sandboxed frame | Fails by the scan |
| Unseen: a form target and a link `ping`, never clicked; a delayed refresh; a lazy image far below the first screen | Fails by the scan |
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

`docs/agents/layout.md` and `AGENTS.md` where folders change.

## Risks and open questions

A script that waits for a click runs only if the harness sends one. The E2 and E4 inputs in `files/` are rebuilt from descriptions, and no browser has run them.

## Definition of done

- [ ] Claimed: first commit moved this file `ready/` -> `ongoing/`
- [ ] Follows the applicable guidelines
- [ ] Both `/code-review` rounds run per `AGENTS.md`; findings and fixes in commit messages
- [ ] `/write-readable-code` run if code changed; findings fixed or explained, listed in commit messages
- [ ] Prose drafted with `/writing` and reviewed with `/writing-review`
- [ ] `make check` and `make test` green
- [ ] Moved `ongoing/` -> `done/` in the last work commit; plan updated; Implementation Record added
