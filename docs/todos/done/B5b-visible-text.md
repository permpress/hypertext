# B5b: Read the visible text of a live page and of a saved file

| Field | Value |
|---|---|
| ID | `B5b` |
| Status | `done` |
| Plan | [packmein v1](../../plans/packmein-v1.md), sections 7.1, 7.2 and 9.2 |
| Depends on | B5a |
| ADRs | [0002](../../decisions/0002-mit-clean-implementation.md), [0004](../../decisions/0004-split-packages-under-packmein-scope.md) |
| Branch | `test/b5b-visible-text` |
| PR title | `test(harness): read the visible text of live pages and saved files` |
| Size | M (planned) |
| PR | — |

## Goal

Read the text that Chrome shows, from a live page on the fixture server and from a saved file on disk.

## Context

- [Plan](../../plans/packmein-v1.md), section 7.1: read reference text through the debugging interface, not through packmein code.
- [Opening a live page](../done/B5a-live-page.md): the browser this builds on.
- Throwaway probes in Chrome 158, 2026-12-03: `DOMSnapshot.captureSnapshot` lists slotted nodes under their slots, and a list marker is a text of its own.
- The same probes: text folded in a closed `details`, or under `hidden="until-found"`, still had boxes. The values of form fields had no text.

## Scope

**In scope:** the visible text of the top document and its shadow trees, a rule for what counts as shown, and stopping animations.

**Out of scope:** scores and saved fixture files ([B5c](B5c-text-scores.md)) and frames ([B5d](B5d-frame-text.md)).

## Target files

| File | Change |
|---|---|
| `packages/harness/src/reference.ts` | (new) the visible text of a live page and of a saved file |
| `packages/harness/src/open-offline.ts` | ask the snapshot for chosen styles |
| `packages/harness/test/reference.test.ts` | (new) text cases |

## Steps

- [ ] Stop animations, then read the text from one snapshot, so that it belongs to one moment.
- [ ] Leave out text that the page does not show.

## Edge cases (must be covered)

| Input | Expected |
|---|---|
| Text hidden by an attribute or a style, or folded in a closed `details` | Left out |
| Content inside open and nested shadow trees, with slots | Read in the order the slots give |
| A page with a frame | Reading fails until frames are read |
| An animated page read twice | The same text |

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

## Implementation Record

Done 2026-12-03.

- **Built:** `packages/harness/src/reference.ts` reads the text Chrome shows of a live page (`readLiveText`) and of a saved file (`readSavedText`); `visibleText` is the rule. `open-offline.ts` asks the snapshot for `visibility`, `opacity` and `content-visibility`, and freezes animations at their start before the snapshot.
- **The rule:** a text node counts when it has a box, its `visibility` is visible, and neither it nor a box around it has `opacity: 0` or `content-visibility: hidden`. Entries are one per text node, with white space collapsed. This is our proposal.
- **Left out by design:** list markers, `::before` and `::after` content, form field values, and text hidden only by size, colour, position or a clip.
- **Frames:** a page with an `iframe`, `frame`, `object` or `embed` throws until [B5d](../ongoing/B5d-frame-text.md).
- **Animations:** frozen through the `Animation` domain: rate 0, then each started animation seeked to its end, or to its start when it repeats forever. A first version seeked all to the start; the code review showed that this hid the text of every finished fade-in, so a test now covers a `forwards` fade, a plain one and an endless one. A document style sheet was not used, as it would not reach shadow trees. An animation that starts after the freeze keeps running.
- **Animation limits:** a handler that reacts to `animationend` may change the page after the seeks, and the snapshot follows at once. An endless animation with a negative delay rests at time 0, which is already inside its cycle. A negative-delay `forwards` fade and a cancelled transition were tried and read correctly.
- **Tests:** `test/reference.test.ts`, 8 cases; the full suite passed on Node.
- **Not run:** Linux by hand, and Bun for the browser tests (skipped by design).
