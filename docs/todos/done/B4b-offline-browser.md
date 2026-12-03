# B4b: Open saved files offline and fail on the network attempts Chrome shows

| Field | Value |
|---|---|
| ID | `B4b` |
| Status | `done` |
| Plan | [packmein v1](../../plans/packmein-v1.md), sections 7.1, 7.3 and 9.2 |
| Depends on | B4a |
| ADRs | [0002](../../decisions/0002-mit-clean-implementation.md), [0004](../../decisions/0004-split-packages-under-packmein-scope.md) |
| Branch | `test/b4b-offline-browser` |
| PR title | `test(harness): open saved files offline and fail on network attempts` |
| Size | L (planned as M after the split) |
| PR | [#16](https://github.com/permpress/packmein/pull/16) |

## Goal

Open a saved file offline in headless Chrome and report the connections, requests and policy-blocked loads that Chrome shows. Name lookups could not be observed.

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
| `packages/harness/test/offline.test.ts`, `chrome.test.ts` | (new) |

## Steps

- [x] Show that the browser cannot reach past the sinkhole before opening a faulty file.
- [x] Open files from disk in a temporary profile, with every host sent to the sinkhole.
- [x] Disable sandboxed-frame isolation so frame requests are visible.
- [ ] Collect console policy messages and the browser's resolver log. Every content security policy issue Chrome raises is reported; the resolver log is not read, see the Implementation Record.
- [x] Leave no browser process or profile behind, after failures and time limits too.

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
- [ ] Follows the applicable guidelines (not met: size, see the Implementation Record)
- [x] Both `/code-review` rounds run per `AGENTS.md`; findings and fixes in commit messages
- [x] `/write-readable-code` run if code changed; findings fixed or explained, listed in commit messages
- [ ] Prose drafted with `/writing` and reviewed with `/writing-review`
- [x] `make check` and `make test` green
- [x] Moved `ongoing/` -> `done/` in the last work commit; plan updated; Implementation Record added

## Implementation Record (2026-12-03)

### `checkOffline` reports three kinds of network signal

- **Built:** `checkOffline(path)` starts the installed Google Chrome headless with a new temporary profile and drives it through DevTools Protocol pipes.
- **Findings:** it reports sinkhole connections, requests and every content security policy issue. Each is a `load` finding, except a blocked script, which is a `script` finding.
- **End of a run:** after the load event, the run waits until one second passes with no new browser event or connection. The page must then answer a command.
- **Failures:** the check throws if the path is not a regular file. It also throws if the browser dies, the page crashes or detaches, or Chrome sends an unreadable message. The same holds if the page does not load and fall quiet within the time limit, 60 seconds by default. The first browser test on a CI run took 17 seconds.
- **Lost page:** a crash or detachment ends every wait for the page, from the moment it is attached.
- **Time limit:** it covers the work with the browser. Writing the profile comes before it, and ending the processes has its own limit of 10 seconds.
- **No dependency added:** Node's standard library drives Chrome, so `playwright-core` and a browser download are not needed.
- **Tested:** `make ci` on macOS 27.0.1 with Chrome 158.0.8127.89, Node 24.19.0 and Bun 1.4.4. CI passed on the Ubuntu runner with Chrome 158.

### Isolation needed a setting that the proxy switches did not give

A throwaway page was opened before any faulty file. With a SOCKS proxy and host-resolver rules, WebRTC still sent UDP datagrams to a loopback listener and to the documentation address `192.0.2.1`. A profile setting stopped them. A test now fails if a loopback listener receives anything; removing the setting made it fail.

Chrome also connected to Google hosts on an empty page. Settings and switches stop that: on macOS an empty page then made no connection in 90 seconds. On the Linux runner Chrome still connected to `redirector.gvt1.com` until spelling checks were turned off.

### Name lookups were not observable, and WebRTC went around the proxy

- **Name lookups:** `dns-prefetch` gave no sinkhole connection, request or policy message. Network logs from throwaway runs, with and without the proxy, named no planted host. Both used a resolver rule that fails every name. [E1](../../research/capture-engine/offline-output.md) saw such lookups in a Chromium 159 test build without that rule, so the rule or the build may explain the difference. `checkOffline` therefore reads no resolver log, and only the static scan reports the hint.
- **WebRTC:** a SOCKS proxy alone does not keep a page's script off the network, as shown above.

A one-off probe, not committed, planted references with and without a policy, mostly at the top, in a sandboxed frame and in a shadow template. As E1 found, a blocked frame and `preconnect` still opened connections.

| Planted, never clicked | Seen by `checkOffline`'s signals in the probe |
|---|---|
| `dns-prefetch` | Nothing |
| Refresh tag in a sandboxed frame or shadow template | Nothing |
| `srcset` whose remote candidate Chrome does not pick | Nothing |
| Web manifest | Only when placed before the policy tag |
| Icon without a policy | Nothing |
| Font declared in a shadow template | Nothing |
| Sibling file framed inside a sandboxed frame | Nothing |
| Form target, link `ping` | Nothing |

Tests also show nothing for a refresh delayed by five seconds, or for a lazy image far below the first screen. A throwaway run of `scanFile` failed each case in the table, both of these and `dns-prefetch`. [B4c](../ready/B4c-browser-scripts-secrets.md) joins the scan to this check.

### Limits

- Hover, clicks, scrolling, printing and loads that start after the quiet second are not exercised.
- No file was found that makes Chrome detach its page; a stand-in browser tests that path.
- A stand-in browser also tests a crash during setup. Whether real Chrome reports one that early, or leaves a command unanswered after it, was not shown.
- Whether the correct file renders was not checked.
- Only macOS and Linux paths to Google Chrome are known. Windows is not supported.
- If the harness process is killed, Chrome exits but its temporary profile stays. This was checked once on macOS with `SIGKILL` and `SIGINT`.
- On Linux, Chrome aborted when the temporary folder's path was long; we take the cause to be the limit on a socket path. The error now carries Chrome's output.
- Linux isolation rests on the same tests. The UDP setting was removed and tried only on macOS.

### Deviations and reviews

- **Split:** script runs, planted secrets and the planted faults moved to [B4c](../ready/B4c-browser-scripts-secrets.md).
- **Chrome is not pinned:** the todo before the split asked CI to install a pinned Chromium. CI uses the runner's Google Chrome and prints its version, so a new runner image can change results.
- **Resolver log:** not read. [B6](../ready/B6-firefox-and-webkit.md) now holds the search for a way to observe lookups.
- **Size:** about 1,100 changed lines of code and tests, past the limit of about 400.
- **Scan messages:** commit 65c9f43, labelled a refactor, also raised the length of an address in a static scan finding from 80 to 200 characters. Both checks now cut alike.
- **Edge case not met:** `dns-prefetch` does not fail in the browser run. The static scan reports it.
- **Reviews:** a first `/code-review high` with Opus, a `/write-readable-code` review and a second, medium `/code-review` have run, and later commits fix their findings. The readability reader also raised two possible bugs around a lost page; both were real and are fixed. No third code review follows, so the fixes for the second have had none. The `/writing-review` has not run yet.
