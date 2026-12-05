# B15b: Read and write form and dialog state

| Field | Value |
|---|---|
| ID | `B15b` |
| Status | `ready` |
| Plan | [packmein v1](../../plans/packmein-v1.md), sections 5.3, 5.6, 7.2 and 9.2 (row 11 onward, forms); decision D27 |
| Depends on | B10, B15a |
| ADRs | None |
| Branch | `feat/b15b-form-state` |
| PR title | `feat(browser): keep checked, selected, typed and open state, and report state-dropped only for what is withheld` |
| Size | L planned (about 350 lines of source, 550 of tests); expect more. If the diff passes 900 lines, move the serializer half (writing state records) to its own pull request |
| PR | — |

## Goal

Keep what a reader sees in a form. After this todo the walker reads checked boxes and radios, selected options, typed text (with `formText`) and open dialogs and `details` from the live page, never reading a secret. The serializer writes them as attributes and text, and the loss `state-dropped` becomes informational again, because it then names only what was withheld on purpose. A new `forms` fixture, with planted secrets, passes the state measure.

## Context

- Plan section 7.2: "Declared form, dialog, shadow and canvas state" must pass on every fixture. Section 5.3: `formText` default false.
- [B7](../done/B7-state-and-cost-measures.md): the state measure reads `checkbox:`/`radio:` lines, `value:` lines for text, `option:`, `dialog:open`, and canvas hashes; password, hidden, file and secret `autocomplete` values are left out; an order score by longest common subsequence.
- [B8](../done/B8-record-and-report-types.md): `ElementState` is `checked`, `value`, `selected`, `open` or `canvas`. `boundsViolation` does not check a `value` text (an open B8 item; this todo adds the check).
- [B9a](../done/B9a-serializer-documents.md): `serializeFrame` drops state records and notes `state-dropped` for each; the code was classified informational (D27, open item).
- **Owner, 2026-12-05 (in flight):** `state-dropped` counts as content (the file is `partial`) until state is written, so this todo flips it to informational when state is kept. That change sets the table entry to `true`; this one sets it back to `false`. Check `packages/core/src/losses.ts` before claiming.
- [B15a](B15a-secret-fields-in-markup.md): the lists and the markup rule. [B10](B10-page-walker-and-bundle.md): input values and textarea text never recorded, `formText: true` unsupported in a page.

## Scope

**In scope:** state reads for `input` (checkbox, radio, text-like), `textarea`, `select`/`option`, `dialog`, `details`; `state` records; the serializer's writing of them; the flip; removing the `formText: true` row from `unsupportedInPage`; bounds on state values; a `forms` fixture.

**Out of scope:** canvas ([B16](B16-canvas-to-image.md)); scroll positions, focus, selection ranges, `indeterminate` and `contenteditable` text (the plan names none; they are not captured, and no loss is reported for them); form submission; autofill.

## Target files

| File | Change |
|---|---|
| `packages/browser/src/walk-state.ts` | (new) reads state through saved getters |
| `packages/browser/src/getters.ts`, `walk.ts` | save `checked`, `value`, `selected`, `selectedOptions`, `type`, `open`, `autocomplete` descriptors; call `walkState` in the same copy |
| `packages/browser/src/snapshot.ts` | `unsupportedInPage` accepts `formText: true`; pass the option to `walk` and `pack` |
| `packages/core/src/serialize.ts` | write state: `checked` on checkbox and radio, `selected` on options, `open` on `dialog` and `details`, `value` on inputs, text of a `textarea`; stop counting state records as ignored |
| `packages/core/src/limits.ts` | `boundsViolation` checks a `value` state against `RECORD_LIMITS.textLength` |
| `packages/core/src/losses.ts` | `'state-dropped': false`, with a comment that says it now means withheld state |
| `packages/harness/fixtures/forms/` | (new) `page.html`, `fixture.json`, `saved.html` |
| `packages/harness/test/snapshot-forms.test.ts` | (new) |
| `packages/browser/test/unsupported.test.ts` | the `formText` row changes |
| `docs/agents/layout.md`, `packages/browser/README.md`, `packages/core/README.md` | document |

## What it does (proposals)

- **Reads.** After the elements are recorded, one `state` record per control: checked for `checkbox` and `radio`; `selected` per `option`; `value` for text-like inputs and `textarea` only when `formText` is true; `open` for `dialog` and `details`. All reads use saved getters. A control that `isSecretField` ([B15a](B15a-secret-fields-in-markup.md)) is not read at all: its value never leaves the page, and the walker notes it so the report holds `state-dropped`.
- **Writes.** The serializer first removes the markup defaults (B15a), then adds the state: `checked` only on checked controls (so a radio group has one), `selected` on selected options, `open` on open `dialog` and `details`, `value` on inputs, the text child of `textarea`. A `value` state on an element that cannot hold one is dropped with `state-dropped`.
- **Modal dialogs.** A dialog opened with `showModal()` matches `:modal`; written as an open non-modal dialog it renders elsewhere. The walker notes `state-dropped` naming `modal dialog`, so the report shows the difference. It stays informational.
- **The flip.** The serializer notes `state-dropped` only for withheld state: secrets, `formText` false, modal dialogs, and a `canvas` record until B16. It no longer notes it for every state record.
- **Unsupported.** `unsupportedInPage` accepts `formText: true`.

## Steps

- [ ] Check the loss table: if the in-flight change has not landed, make the `false` entry and its comment in this change.
- [ ] Write `walk-state.ts` under E10's call rules; test E2's clobbering case (a control named `value`, `checked` or `type`).
- [ ] Teach the serializer to write state; update B9a's tests that expected `state-dropped` for each record.
- [ ] Add the bounds check and its test.
- [ ] Write the `forms` fixture with planted secrets (password, hidden token, cc field, one-time code, `meta` token) and typed text; end-to-end tests with `formText` true and false.
- [ ] Run Firefox and WebKit offline checks (B6).

## Edge cases (must be covered)

| Input | Expected |
|---|---|
| `forms` fixture, `formText: true` | State score 1 (checked, selected, typed, dialog); planted secrets absent from the file; report `complete` |
| Same with the default `formText: false` | Checked, selected and open state kept; typed values absent; `state-dropped` lists what was withheld; `complete` |
| Radio group with the second option checked by script | Only the second has `checked` |
| `select multiple` with two selected options | Both `selected` |
| `textarea` value changed by script | Text child holds the new value (`formText: true`) |
| `<input type=password>` with a value set by script | Not read; no `value`; the planted string appears nowhere in the file |
| A script sets a secret field's `type` to `text` after load | Judged by the live `type` and the markup `type` both; the stricter wins |
| A control named `value` or `checked` (clobbering) | State read through saved getters; correct |
| `dialog.showModal()` | `open`; `state-dropped` detail `modal dialog`; boxes may differ and the fixture records it |
| `details open` toggled by script | `open` present |
| State value over 1 MiB | `INVALID_INPUT` naming the limit |
| State record for a node that is not a control | `state-dropped`; nothing written |
| A control inside a frame or a shadow root | Read and written the same way |

## Acceptance criteria

The `forms` fixture passes the state measure at 1 with `formText: true`, and without typed lines when false (the measure's threshold is met for the lines the option allows). No planted secret reaches the saved file or the records (the test reads the records). The report has no `state-dropped` for kept state and `status: 'complete'`. `make ci` passes.

## Tests

Unit tests in core for the serializer rows and bounds (at least 20), walker rows in the harness with Chrome (at least 15), and the end-to-end file. Measures: state (`compareState`), text, boxes, pixels, offline, planted secrets (static scan and the records). Planted fault: make the walker read a password's value and show the planted-secret test fail; delete a `checked` and show the state score fail.

## Verification

```sh
node --test packages/harness/test/snapshot-forms.test.ts packages/core/test
make ci
```

## Docs to update

Plan sections 5.6, 5.3 and 9.2, and the D27 notes on `state-dropped` (record the final classification); B10's note on `formText`; `docs/agents/layout.md`; READMEs.

## Risks and open questions

- **Owner:** with `formText` false, are markup `value` defaults of text inputs "typed text"? Our reading: yes (conservative: a logged-in page prefills names and emails), so they go, as [B15a](B15a-secret-fields-in-markup.md) does.
- **Fixture options.** `fixture.json` has no place for capture options. Proposal: the test passes `formText` itself and says so; add an `options` field to the manifest only if two fixtures need it.
- **Modal dialogs** change layout when written non-modal; a top-layer fix is not planned.
- **`input` events after capture** are irrelevant; the copy is one instant.

## Definition of done

- [ ] Claimed: first commit moved this file `ready/` -> `ongoing/`
- [ ] Follows the applicable guidelines
- [ ] Both `/code-review` rounds run per `AGENTS.md`; findings and fixes in commit messages
- [ ] `/write-readable-code` run if code changed; findings fixed or explained, listed in commit messages
- [ ] Prose drafted with `/writing` and reviewed with `/writing-review`
- [ ] `make check` and `make test` green
- [ ] Moved `ongoing/` -> `done/` in the last work commit; plan updated; Implementation Record added
