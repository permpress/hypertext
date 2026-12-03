# B5d: Read text inside frames of other origins

| Field | Value |
|---|---|
| ID | `B5d` |
| Status | `ready` |
| Plan | [packmein v1](../../plans/packmein-v1.md), sections 7.1, 7.2 and 9.2 |
| Depends on | B5c |
| ADRs | [0002](../../decisions/0002-mit-clean-implementation.md), [0004](../../decisions/0004-split-packages-under-packmein-scope.md) |
| Branch | `test/b5d-frame-text` |
| PR title | `test(harness): measure the text inside frames` |
| Size | M (planned) |
| PR | — |

## Goal

Read and score the text of nested frames, including those from the other origin.

## Context

- [Offline run](../done/B4b-offline-browser.md): frames in another process are not seen by one session.
- [Opening a live page](../done/B5a-live-page.md): the live `frames` fixture showed this, and failed loads inside such a frame go unnoticed.

## Scope

**In scope:** frame text in order, a saved file for the `frames` fixture, a deleted frame, and failed loads that the page is not told of.

**Out of scope:** resources inside frames ([B5e](B5e-resources.md)).

## Target files

| File | Change |
|---|---|
| `packages/harness/src/reference.ts` | read every frame |
| `packages/harness/fixtures/frames/saved.html` | (new) |

## Steps

- [ ] Prove again that the browser reaches only the fixture server if its switches change.
- [ ] Delete each frame of the correct file and expect a failure.

## Edge cases (must be covered)

| Input | Expected |
|---|---|
| Content only inside a frame, nested or from the other origin | Measured |
| A frame that cannot be read | Reading fails |
| Error status or failed load inside a frame of the other origin | Opening fails |
| A body that never ends in such a frame | Opening fails |
| A failed load of a service worker or a worklet | Opening fails |

## Acceptance criteria

The correct file passes and each deleted frame fails.

## Tests

`node:test` with fixtures, offline; at least one case for each edge case.

## Verification

```sh
make ci
```

## Docs to update

`docs/agents/commands.md`, `docs/agents/layout.md` and `AGENTS.md` where commands or folders change.

## Risks and open questions

Reading frames of another site may need a Chrome switch that changes how the page runs.

## Definition of done

- [ ] Claimed: first commit moved this file `ready/` -> `ongoing/`
- [ ] Follows the applicable guidelines
- [ ] Both `/code-review` rounds run per `AGENTS.md`; findings and fixes in commit messages
- [ ] `/write-readable-code` run if code changed; findings fixed or explained, listed in commit messages
- [ ] Prose drafted with `/writing` and reviewed with `/writing-review`
- [ ] `make check` and `make test` green
- [ ] Moved `ongoing/` -> `done/` in the last work commit; plan updated; Implementation Record added
