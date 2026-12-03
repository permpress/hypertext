# B5a: Open a live fixture page in a browser that reaches only the fixture server

| Field | Value |
|---|---|
| ID | `B5a` |
| Status | `done` |
| Plan | [packmein v1](../../plans/packmein-v1.md), sections 7.1, 7.2 and 9.2 |
| Depends on | B4c |
| ADRs | [0002](../../decisions/0002-mit-clean-implementation.md), [0004](../../decisions/0004-split-packages-under-packmein-scope.md) |
| Branch | `test/b5a-visible-text` |
| PR title | `test(harness): open live fixture pages in a sealed browser` |
| Size | M (planned; split twice, see the Implementation Record) |
| PR | [#18](https://github.com/permpress/packmein/pull/18) |

## Goal

Open a live page from the fixture server in the isolated headless Chrome, with nothing else within its reach.

## Context

- [Offline run](../done/B4b-offline-browser.md): the isolated Chrome and the proxy that holds it in.
- [Plan](../../plans/packmein-v1.md), section 7.1: the reference is read through the browser's debugging interface.

## Scope

**In scope:** a browser that reaches only the local origins it is given, and a check that the live page is whole.

**Out of scope:** visible text and animations ([B5b](../done/B5b-visible-text.md)), scores ([B5c](../done/B5c-text-scores.md)), frames ([B5d](../ongoing/B5d-frame-text.md)), resources ([B5e](../ready/B5e-resources.md)), boxes ([B5f](../ready/B5f-layout-boxes.md)) and pixels ([B5g](../ready/B5g-pixels.md)).

This todo was split from one todo, B5, on 2026-12-03, before building. Reading text moved to B5b during the build.

## Target files

| File | Change |
|---|---|
| `packages/harness/src/sinkhole.ts` | pass connections on to named local origins; refuse the rest |
| `packages/harness/src/open-live.ts` | (new) open a live page |
| `packages/harness/test/open-live.test.ts`, `sinkhole.test.ts` | (new) |

## Steps

- [x] Show that the browser that opens a live page cannot reach anything but the fixture server.
- [x] Fail when the page asked for something it did not get.

## Edge cases (must be covered)

| Input | Expected |
|---|---|
| A live page that asks for another host or another local port | Opening fails; nothing arrives |
| A resource that answers with an error status, or fails without one | Opening fails |
| A load the page's policy blocks | Opening fails |
| A page that goes to another document after loading | Opening fails |
| An icon the page asks for itself, and does not get | Opening fails |
| A load the page cancels | Opens |
| A request, a body or a WebSocket handshake that has not ended at the snapshot | Opening fails |
| A WebSocket handshake answered with an error status | Opening fails |
| A dedicated or shared worker | Opening fails |
| An icon that only a frame names | The page may still lack `/favicon.ico` |
| An origin that is not local, or a request other than to connect | Refused |
| A page with a form | Opens; Chrome asks for nothing of its own |

## Acceptance criteria

Every fixture opens from the server and asks for its resources, and no other listener receives anything.

## Tests

`node:test` with fixtures, offline; at least one case for each edge case.

## Verification

```sh
make ci
```

## Docs to update

`docs/agents/commands.md`, `docs/agents/layout.md` and `AGENTS.md` where commands or folders change.

## Risks and open questions

A service worker, a worklet or a frame in another process hides its failed loads.

## Definition of done

- [x] Claimed: first commit moved this file `ready/` -> `ongoing/`
- [ ] Follows the applicable guidelines (not met: size, see the Implementation Record)
- [x] Both `/code-review` rounds run per `AGENTS.md`; findings and fixes in commit messages
- [x] `/write-readable-code` run if code changed; findings fixed or explained, listed in commit messages
- [x] Prose drafted with `/writing` and reviewed with `/writing-review`
- [x] `make check` and `make test` green
- [x] Moved `ongoing/` -> `done/` in the last work commit; plan updated; Implementation Record added

## Implementation Record (2026-12-03)

### `openLivePage` opens only a whole page, with only the named local origins in reach

- **Built:** `openLivePage(url, localOrigins)` returns what `watchPage` saw of the live page. `checkOffline` and `openLivePage` share `watchIsolated`.
- **Isolation:** Chrome keeps the switches of the offline run. The sinkhole passes on only a connect request to a named origin, and always dials `127.0.0.1`. A named origin must be local, with a port that is not the scheme's own.
- **Proof:** a served page tried other ports on `127.0.0.1` and `localhost`, two remote hosts and UDP. The loopback listeners received nothing, opening failed with the refused destinations, and no process or profile stayed.
- **Whole pages only:** opening fails on a refused connection, a replaced document, or a load that gets an error status or fails without being cancelled. A load the page's policy blocks fails it too, as does a WebSocket error.
- **Still loading:** opening fails when a request or a WebSocket handshake has not ended by the snapshot. One request is exempt: the one for a frame that moved to another process, because Chrome never tells the page that it ended.
- **Icon exception:** a page that names no icon may lack `/favicon.ico`, which Chrome asks for on its own. An icon the page asks for itself must load.
- **Chrome's own traffic:** on a served page with a form, Chrome 158 asked `content-autofill.googleapis.com`. The `AutofillServerCommunication` feature is now off; without that line the form test fails.
- **Fixture server:** it now lists the paths requested of it.
- **No dependency added.**

### Each fixture gave the same texts and requests five times

A throwaway script opened each of the six fixtures five times on macOS 27.0.1 with Chrome 158.0.8127.89, after the second review's fixes. All 30 runs opened. The comparison dropped Chrome's random 32-digit identifiers and sorted the texts and requests.

| Measure | Result |
|---|---|
| Distinct results in five runs | 1 for each fixture |
| Time to open one page | 3.7 to 8.8 s; the slower runs were not examined |
| Manifest texts | All present, except both inner texts of `frames` |

### Frames of the other origin are outside the report

The report of the `frames` fixture holds neither inner text nor the request of the innermost frame, though the server receives that request. We infer that Chrome runs the middle frame in another process. The proxy still holds that process in, but a failed or unfinished load inside it goes unnoticed. [B5d](../ongoing/B5d-frame-text.md) must make it fail.

### Some whole pages fail, and some failed loads go unnoticed

These pages fail although a reader might expect them to open:

- A page with a dedicated or shared worker always fails, since Chrome never tells the page that the worker's script ended. Throwaway probes showed this.
- A fetch whose body the page never reads fails the page, as does a stream it keeps open. No fixture does either.
- A local load that takes longer than the quiet second fails the page.
- A WebSocket that the page closes before it connects fails the page, though the page cancelled it. A throwaway probe showed this; no fixture uses one.
- A connection that has not said where it goes when Chrome is stopped fails the page, though it may have been bound for a named origin. Nothing shows which, so we kept it; no run showed such a failure.
- A page that adds an icon link by script after Chrome has asked for `/favicon.ico` fails, if the server lacks that file.
- We expect a report-only policy to fail the page too; no test serves one.

These failures can go unnoticed:

- A navigation that starts after the quiet second goes unnoticed.
- A service worker and a worklet sent the page no event in those probes, so their failed loads go unnoticed. [B5d](../ongoing/B5d-frame-text.md) must make them fail.

The rest of the limits concern what this todo leaves out or could not test:

- The live page is compared with nothing yet, and no saved file is read.
- Animations are not stopped. The 60-second limit and the icon exception are our proposals.
- A redirect by the server keeps the page, and no test serves one.
- The quiet wait once watched a count of connections that could fall. It now counts arrivals; no run showed a page ending early.
- Linux was not run by hand; CI runs the tests there.

### The todo was split twice to hold the size down

- **First split:** the todo for all fidelity checks became six parts before building.
- **Second split:** with text reading included, code and tests came to about 450 changed lines. Reading moved to a new [B5b](../done/B5b-visible-text.md), and the later parts moved up one letter. The reading code was dropped, and B5b records what probes showed.
- **Names:** the branch is still `test/b5a-visible-text`.

### Reviews and recorded departures

- **Reviews:** a first `/code-review high` with Opus, `/write-readable-code` and a second, medium `/code-review` have run, and later commits fix or explain their findings. No third code review follows, so the fixes for the second have had none. `/writing-review` then ran over the prose.
- **Merge, not rebase:** `main` moved and conflicted, and was merged into the branch to avoid a force-push, though the git workflow says to rebase. The squash merge drops the merge commit.
- **Shared watcher:** `watchPage` and `watchIsolated` stay in `open-offline.ts`, and its header says so. Moving them would have added to the size.
- **Size:** code and tests are about 870 changed lines, up from about 300 before the review fixes. The pull request is far past the limit of about 400. Most of the rest is the todo files of the split.
- **Done before review:** this todo moved to `done/` in the last work commit, as the board's rules say, while review boxes were still open on the open pull request.
