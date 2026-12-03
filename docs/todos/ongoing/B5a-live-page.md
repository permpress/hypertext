# B5a: Open a live fixture page in a browser that reaches only the fixture server

| Field | Value |
|---|---|
| ID | `B5a` |
| Status | `ongoing` |
| Plan | [packmein v1](../../plans/packmein-v1.md), sections 7.1, 7.2 and 9.2 |
| Depends on | B4c |
| ADRs | [0002](../../decisions/0002-mit-clean-implementation.md), [0004](../../decisions/0004-split-packages-under-packmein-scope.md) |
| Branch | `test/b5a-visible-text` |
| PR title | `test(harness): open live fixture pages in a sealed browser` |
| Size | M (planned; split twice, see the Implementation Record) |
| PR | — |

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

- [ ] Show that the browser that opens a live page cannot reach anything but the fixture server.
- [ ] Fail when the page asked for something it did not get.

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

- [ ] Claimed: first commit moved this file `ready/` -> `ongoing/`
- [ ] Follows the applicable guidelines
- [ ] Both `/code-review` rounds run per `AGENTS.md`; findings and fixes in commit messages
- [ ] `/write-readable-code` run if code changed; findings fixed or explained, listed in commit messages
- [ ] Prose drafted with `/writing` and reviewed with `/writing-review`
- [ ] `make check` and `make test` green
- [ ] Moved `ongoing/` -> `done/` in the last work commit; plan updated; Implementation Record added
