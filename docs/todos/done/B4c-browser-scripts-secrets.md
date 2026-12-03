# B4c: Fail saved files that run a script or show a planted secret in the browser

| Field | Value |
|---|---|
| ID | `B4c` |
| Status | `done` |
| Plan | [packmein v1](../../plans/packmein-v1.md), sections 7.1, 7.3 and 9.2 |
| Depends on | B4b |
| ADRs | [0002](../../decisions/0002-mit-clean-implementation.md), [0004](../../decisions/0004-split-packages-under-packmein-scope.md) |
| Branch | `test/b4c-browser-scripts-secrets` |
| PR title | `test(harness): fail saved files on script runs and planted secrets` |
| Size | L (planned as M; not split) |
| PR | [#17](https://github.com/permpress/packmein/pull/17) |

## Goal

Add script runs and planted secrets to the offline browser run, join it with the static scan, and run the planted faults of which the browser shows something.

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

- [x] Combine the findings of `scanFile` with those of the browser run.
- [x] Report script that Chrome runs; script that the file's policy blocks is already reported.
- [x] Search what the browser shows and requests for the planted secrets.
- [ ] Open each fault in `files/faulty/planted.json` in the three positions that `scan.test.ts` builds (not met: see Deviations).
- [x] Move that builder into `src/`, and use it in the offline tests in place of the copied frame wrapper.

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

- [x] Claimed: first commit moved this file `ready/` -> `ongoing/`
- [ ] Follows the applicable guidelines (not met: size, see the Implementation Record)
- [x] Both `/code-review` rounds run per `AGENTS.md`; findings and fixes in commit messages
- [x] `/write-readable-code` run if code changed; findings fixed or explained, listed in commit messages
- [x] Prose drafted with `/writing` and reviewed with `/writing-review`
- [x] `make check` and `make test` green
- [x] Moved `ongoing/` -> `done/` in the last work commit; plan updated; Implementation Record added

## Implementation Record (2026-12-03)

### `checkOffline` now fails on scripts, secrets and the static findings

- **Built:** `checkOffline(path, { secrets })` returns the findings of the browser run and of `scanFile`. It refuses an empty secret before it starts a browser.
- **Scripts:** the Chrome debugger reports each script that Chrome compiles or fails to parse. A script that the file's policy blocks is never compiled, so only the policy finding names it.
- **Chrome's own scripts:** the error page that replaces a failed navigation runs scripts. The check drops a script from an isolated world, and one whose holding address is the error page's. A file's script cannot rename that address.
- **Secrets:** a snapshot of the page, taken once it is quiet, is searched. It holds attributes, input values, frames, closed shadow roots and the text that CSS generates. Request addresses, headers and bodies, socket addresses and sinkhole destinations are searched too. The check asks Chrome for a body that a request's event leaves out, such as a blob. A body it cannot fetch is a finding.
- **Back to front:** each document's joined text is also searched from its end, which finds a bidirectional override over the whole secret and a reversed row of single letters.
- **Builder:** the planting positions and the reading of `planted.json` moved to `src/planted.ts`.
- **Tests:** a planted fault is opened only in positions where a test asserts what Chrome shows, including positions where it shows nothing. The scan's own tests cover every fault in every position, and one test shows that both kinds of finding are returned.
- **Runtimes:** Node runs the browser tests, with test files in parallel. Bun skips them except one, which starts Chrome through its pipes.
- **No dependency added.**

### Two rebuilt inputs could not run code until they were corrected

- **ISO-2022-JP file:** as first rebuilt, the handler stayed inside the `title` value, so no code could run. In the corrected file, a test shows that Chrome parses an `onmouseover` attribute. A one-off probe sent that event, and Chrome compiled the handler.
- **Closed shadow root:** its handler waited for an image to load, but the image data is cut short. It now waits for the error, and a test shows that Chrome runs it on opening.

### Chrome showed what the earlier results had left untried

A one-off probe, not committed, opened every planted fault in each position and read the browser signals alone.

| Input | Chrome 158.0.8127.89 |
|---|---|
| Handler under `select`; tag hidden after `textarea` | Ran on opening, except in a sandboxed frame; E2 had seen the `select` handler run |
| Split SVG style, and SVG `mask` and `cursor`, under `select` | Made requests, as E2 found |
| Script inside `style` under `select` | No script and no request; we infer that Chrome reads it as style text |
| Image with a handler inside `noscript` | Nothing at the top level; a request from a sandboxed frame |
| Both E4 base64 inputs | Nothing on opening; synthetic events, which reached no sandboxed frame, made Chrome compile the handler |
| `javascript:` links, SVG animation, script in a sandboxed frame | Nothing |

The static scan fails every row. The `noscript` row agrees with E4's untried reading that a parser with scripts off treats the content as markup.

### Package tests now run about three times faster on Node

The first review's fixes opened fewer pages and split the browser tests into files that run in parallel. Bun also stopped running most of them.

| Package tests | Before the first review | After its fixes |
|---|---|---|
| Node, macOS | 385 to 442 s | 115 s |
| Bun, macOS | 378 to 460 s | 9 s |
| Node, Ubuntu runner | 289 s | 104 s |
| Bun, Ubuntu runner | 295 s | 8 s |

The Ubuntu `code` job fell from 10 minutes 5 seconds, with Chrome 158.0.8127.88, to 2 minutes 8 seconds, with Chrome 158.0.8127.36.

### Limits

- No click, hover or other event is sent, so a handler that waits for one is left to the static scan.
- The browser's secret search reads `data:` addresses as written, so a secret in base64 data is left to the scan. The snapshot also lacks template content and CSS that applies to nothing.
- The page is searched once, after it falls quiet. Content that was removed earlier is missed.
- A navigation after the load replaces the page before the search. In a one-off probe, a refresh to `about:blank` hid a secret that CSS had put together; the scan still failed the refresh tag.
- The search finds reordered text only when a document's whole joined text reads back to front. Bidirectional controls over parts of a secret, CSS `order`, positioning and a reversed row of longer pieces all hide it from the search.
- In a one-off probe, the event of a request with a stream as its body named no body, so none is asked for.
- Scripts in workers and new windows are not watched; the script that starts one is reported.
- Whether a correct file renders was still not checked.

### Deviations and reviews

- **Planted faults:** not every fault is opened in every position. 48 faults in three positions make 144 pages, and Chrome opens 55 of them, from the 20 faults of which a test asserts signals. The scan's tests cover all 144. The test that opened every file in `files/faulty/` is gone. Each of its two files, one of them the ISO-2022-JP file, now goes through `checkOffline` in its own test.
- **Size:** about 1,100 added and 450 removed lines, many of them tests moved between files. The change is far past size M and the limit of about 400, and the todo was not split.
- **Files:** no file for the browser run alone was added; those cases are written in the `offline*.test.ts` files. The two corrected inputs are the changes under `files/`.
- **Interface:** `watchPage` now returns the findings with the texts to search, and `BROWSER_SIGNALS` lists where the browser run's findings are.
- **Reviews:** a first `/code-review high` with Opus, a `/write-readable-code` review and a second, medium `/code-review` have run, and later commits fix their findings. The readability reader also raised a possible bug: a request reported during the last commands went without its left-out body. It was real and is fixed. The second code review found among other things that losing the page while a body was awaited let the check resolve; it now throws. No third code review follows. `/writing-review` then tightened this record and the command notes.
