# B5a: Read the visible text of a live fixture page and of a saved file

| Field | Value |
|---|---|
| ID | `B5a` |
| Status | `ongoing` |
| Plan | [packmein v1](../../plans/packmein-v1.md), sections 7.1, 7.2 and 9.2 |
| Depends on | B4c |
| ADRs | [0002](../../decisions/0002-mit-clean-implementation.md), [0004](../../decisions/0004-split-packages-under-packmein-scope.md) |
| Branch | `test/b5a-visible-text` |
| PR title | `test(harness): read the visible text of live pages and saved files` |
| Size | M (planned) |
| PR | — |

## Goal

Read the text that Chrome shows, first from a live page on the fixture server and then from a saved file on disk.

## Context

- [Plan](../../plans/packmein-v1.md), section 7.1: read reference text through the debugging interface, not through packmein code.
- [Offline run](../done/B4b-offline-browser.md): the isolated Chrome and the proxy that holds it in.

## Scope

**In scope:** a browser that reaches only the fixture server, and the visible text of the top document and its shadow trees.

**Out of scope:** scores and saved fixture files ([B5b](../ready/B5b-text-scores.md)), frames ([B5c](../ready/B5c-frame-text.md)), resources ([B5d](../ready/B5d-resources.md)), boxes and animations ([B5e](../ready/B5e-layout-boxes.md)) and pixels ([B5f](../ready/B5f-pixels.md)).

Split from one todo, B5, on 2026-12-03, before building, to keep each pull request near the size limit.

## Target files

| File | Change |
|---|---|
| `packages/harness/src/sinkhole.ts` | forward connections to named local origins; refuse the rest |
| `packages/harness/src/reference.ts` | (new) the visible text of a live page and of a saved file |
| `packages/harness/test/reference.test.ts` | (new) |

## Steps

- [ ] Show that the browser that reads a live page cannot reach anything but the fixture server.
- [ ] Read the text from one snapshot, so that it belongs to one moment.
- [ ] Leave out text that the page does not show.

## Edge cases (must be covered)

| Input | Expected |
|---|---|
| A live page that asks for another host or another local port | Reading fails; nothing arrives |
| Text hidden by an attribute or a style | Left out |
| Content inside open and nested shadow trees, with a slot | Read in the order shown |
| A page with a frame | Reading fails until frames are read |

## Acceptance criteria

The text read from each fixture without frames matches its manifest.

## Tests

`node:test` with fixtures, offline; at least one case for each edge case.

## Verification

```sh
make ci
```

## Docs to update

`docs/agents/commands.md`, `docs/agents/layout.md` and `AGENTS.md` where commands or folders change.

## Risks and open questions

The rule for what counts as shown is a proposal.

## Definition of done

- [ ] Claimed: first commit moved this file `ready/` -> `ongoing/`
- [ ] Follows the applicable guidelines
- [ ] Both `/code-review` rounds run per `AGENTS.md`; findings and fixes in commit messages
- [ ] `/write-readable-code` run if code changed; findings fixed or explained, listed in commit messages
- [ ] Prose drafted with `/writing` and reviewed with `/writing-review`
- [ ] `make check` and `make test` green
- [ ] Moved `ongoing/` -> `done/` in the last work commit; plan updated; Implementation Record added
