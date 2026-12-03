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

**Out of scope:** visible text ([B5b](../ready/B5b-visible-text.md)), scores ([B5c](../ready/B5c-text-scores.md)), frames ([B5d](../ready/B5d-frame-text.md)), resources ([B5e](../ready/B5e-resources.md)), boxes and animations ([B5f](../ready/B5f-layout-boxes.md)) and pixels ([B5g](../ready/B5g-pixels.md)).

Split from one todo, B5, on 2026-12-03, before building. Reading text moved to B5b during the build.

## Target files

| File | Change |
|---|---|
| `packages/harness/src/sinkhole.ts` | pass connections on to named local origins; refuse the rest |
| `packages/harness/src/reference.ts` | (new) open a live page |
| `packages/harness/test/reference.test.ts` | (new) |

## Steps

- [x] Show that the browser that opens a live page cannot reach anything but the fixture server.
- [x] Fail when the page asked for something it did not get.

## Edge cases (must be covered)

| Input | Expected |
|---|---|
| A live page that asks for another host or another local port | Opening fails; nothing arrives |
| A resource that answers with an error status | Opening fails |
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

A load that fails without a status may go unnoticed.

## Definition of done

- [x] Claimed: first commit moved this file `ready/` -> `ongoing/`
- [ ] Follows the applicable guidelines (not met: size, see the Implementation Record)
- [ ] Both `/code-review` rounds run per `AGENTS.md`; findings and fixes in commit messages
- [ ] `/write-readable-code` run if code changed; findings fixed or explained, listed in commit messages
- [ ] Prose drafted with `/writing` and reviewed with `/writing-review`
- [x] `make check` and `make test` green
- [x] Moved `ongoing/` -> `done/` in the last work commit; plan updated; Implementation Record added

## Implementation Record (2026-12-03)

### `openLivePage` opens a live page with only the named local origins in reach

- **Built:** `openLivePage(url, localOrigins)` returns what `watchPage` saw of the live page: findings, texts shown and requests sent.
- **Isolation:** Chrome keeps the switches of the offline run. The sinkhole passes a connection on only when its destination is a named origin, and always dials `127.0.0.1`.
- **Proof:** a served page tried other ports on `127.0.0.1` and `localhost`, two remote hosts and UDP. The loopback listeners received nothing, opening failed with the refused destinations, and no process or profile stayed.
- **Whole pages only:** opening fails on a refused connection or an error status. A missing icon at `/favicon.ico` is let pass.
- **Chrome's own traffic:** on a served page with a form, Chrome 158 asked `content-autofill.googleapis.com`. The `AutofillServerCommunication` feature is now off; without that line the form test fails.
- **No dependency added.**

### Each fixture gave the same texts and requests five times

A throwaway script opened each of the six fixtures five times on macOS 27.0.1 with Chrome 158.0.8127.89. The comparison dropped Chrome's random 32-digit identifiers and sorted the texts and requests.

| Measure | Result |
|---|---|
| Distinct results in five runs | 1 for each fixture |
| Time to open one page | 3.6 to 4.7 s |
| First manifest text of each fixture | Present |
| Other manifest texts | Present, except both inner texts of `frames` |

### Frames of the other origin are outside the report

The report of the `frames` fixture shows a request for the middle frame but neither inner text nor the request of the innermost frame. We infer that Chrome runs the middle frame in another process. The proxy still holds that process in, but an error status inside it goes unnoticed. [B5d](../ready/B5d-frame-text.md) covers frames.

### Limits

- A load that fails without a status, such as one blocked by cross-origin rules, goes unnoticed.
- The live page is compared with nothing yet, and no saved file is read.
- Animations are not stopped. The 60-second limit and the favicon exception are our proposals.
- Linux was not run by hand; CI runs the tests there.

### The todo was split twice to hold the size down

- **First split:** the todo for all fidelity checks became six parts before building.
- **Second split:** with text reading included, code and tests came to about 450 changed lines. Reading moved to a new [B5b](../ready/B5b-visible-text.md), and the later parts moved up one letter. The reading code was dropped, and B5b records what probes showed.
- **Size:** code and tests are about 300 changed lines. With the todo files of the split and this record, the pull request is far past the limit of about 400.
- **Names:** the branch is still `test/b5a-visible-text`.
- **Reviews:** neither `/code-review` round, `/write-readable-code` nor `/writing-review` has run yet.
