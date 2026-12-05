# B15a: Remove secrets from form markup

| Field | Value |
|---|---|
| ID | `B15a` |
| Status | `ready` |
| Plan | [packmein v1](../../plans/packmein-v1.md), sections 5.6 and 9.2 (row 11 onward, forms); decision D27 |
| Depends on | B9a |
| ADRs | None |
| Branch | `feat/b15a-secret-fields-in-markup` |
| PR title | `feat(core): remove password, hidden, file, payment and one-time-code fields and forgery tokens from markup` |
| Size | M planned (about 200 lines of source, 350 of tests); expect L |
| PR | — |

## Goal

Make plan section 5.6's secret rule true for markup: "passwords, file inputs, hidden inputs, payment fields, one-time codes and request-forgery tokens are removed. Typed text, including text-area content, is saved only with `formText`." The serializer applies it to the records it is given, so no route can leak a secret by forgetting to. [B15b](B15b-write-form-state.md) and [B15c](B15c-walk-form-state.md) apply the same rule to state.

## Context

- Plan section 5.6: the rule, and its limit: "tests prove planted secrets are removed. Pages may hold other private data, so a logged-in capture is private."
- [B10](B10-page-walker-and-bundle.md) (proposal): the walker never records the `value` attribute of an `input` or the text of a `textarea`, and "does not yet know password, hidden, payment and one-time-code fields". The serializer today keeps a `value` attribute it is given and writes `textarea` children.
- Harness [B4c](../done/B4c-browser-scripts-secrets.md) plants secrets in files and checks they are gone. `packages/harness/src/state.ts` `namesSecret` already reads `cc-*` and `one-time-code` tokens of `autocomplete` (case-insensitive, space separated, as in `section-pay billing cc-number`).
- [B7](../done/B7-state-and-cost-measures.md): the state measure leaves out password, hidden and file values.
- Pending owner answer (2026-12-05, a core change is in flight): `state-dropped` counts as content, so the file is `partial`, until state is written. Today `losses.ts` still lists it as informational. This todo notes `state-dropped` for each removal and leaves its classification alone. After the in-flight change, a page with a password or a prefilled field is `partial` until [B16](B16-canvas-to-image.md) flips the code.

## Scope

**In scope:** rules in `rules.ts` and their use in `serialize.ts`; input types, `autocomplete` tokens and `meta` names; planted secrets in the harness; tests.

**Out of scope:** state ([B15b](B15b-write-form-state.md) writes it, [B15c](B15c-walk-form-state.md) reads it); real-page secret scanning (the plan says tests prove planted secrets only); `data-*` attributes with tokens (not in the plan).

## Target files

| File | Change |
|---|---|
| `packages/core/src/rules.ts` | (tests import the lists, so knip sees them) `SECRET_INPUT_TYPES`, `SECRET_AUTOCOMPLETE`, `FORGERY_TOKEN_NAMES`, `TYPED_TEXT_INPUT_TYPES`; functions `isSecretField(element: { type, autocomplete, name })` and `isTypedText(type)` |
| `packages/core/src/serialize.ts`, `pack.ts` | apply the rules to `input`, `textarea` and `meta`; `SerializeContext` gains `formText: boolean`, which `pack` passes from the options |
| `packages/core/src/index.ts` | export `isSecretField` and `isTypedText`, which [B15c](B15c-walk-form-state.md) uses in the walker (core is the one home of the lists) |
| `packages/core/test/serialize-secrets.test.ts` | (new) |
| `packages/harness/test/hostile-cases.ts`, `hostile-run.ts` | planted secrets in markup, expected absent from every released file |
| `docs/agents/layout.md`, `packages/core/README.md` | say what is removed |

## What it does (proposals; the lists need an owner check)

- **Never kept.** The `value` of `input` types `password`, `hidden` and `file`, and of any input whose `autocomplete` has a token `one-time-code` or one starting `cc-`. A `hidden` input is removed whole, since it shows nothing. Each removal notes `state-dropped` with the element name; the loss table is not changed here.
- **Typed text.** The `value` attribute of text-like inputs (`text`, `search`, `email`, `url`, `tel`, `number`, the date and time types, `range`, `color`, and no type) and the children of `textarea` are removed unless `formText` is true. These removals follow an option.
- **Kept.** `value` of `checkbox`, `radio`, `button`, `submit`, `reset` and `image` (labels the page shows, not typed text); `option` and `button` `value`.
- **Forgery tokens.** A `meta` whose `name` is `csrf-token`, `csrf-param`, `xsrf-token`, `_csrf` or `authenticity_token` is removed. An `input` named `csrf_token`, `_csrf`, `_token`, `authenticity_token`, `__RequestVerificationToken`, `csrfmiddlewaretoken` or `xsrf_token` (case-insensitive) loses its value whatever its type. The list is ours, from common web frameworks.
- **Text areas and selects with a secret `autocomplete`:** a `textarea`'s children go, and a `select`'s options lose `selected`.

## Steps

- [ ] Check the lists against framework documentation (Rails, Django, Laravel, ASP.NET, Spring), and record the sources in the PR. This is small research: do it first, and shrink the list wherever a name is not documented.
- [ ] Write the rules with the lists as data and one test per member.
- [ ] Add `formText` to the serializer context and to `pack`.
- [ ] Apply the rules in `serialize.ts` and note `state-dropped`.
- [ ] Add planted secrets to the harness and show they are absent from every released file.

## Edge cases (must be covered)

| Input | Expected |
|---|---|
| `<input type=password value="s3cret">` | Element kept without `value`; `state-dropped` |
| `<input type=hidden name=authenticity_token value=x>` | Element removed; `state-dropped` |
| `<input type=file value=...>` | No `value` |
| `<input type=text autocomplete="section-pay billing CC-Number" value="4111...">` | No `value`, even with `formText: true` |
| `<input autocomplete="one-time-code" value="123456">` | No `value`, even with `formText: true` |
| `<input type=text value="Ada">`, `formText` false (default) | No `value` |
| The same with `formText: true` | `value="Ada"` kept |
| `<textarea>Dear Ada</textarea>`, default | Empty `textarea`; `state-dropped`; with `formText: true` the text is kept |
| `<textarea autocomplete="cc-number">` with `formText: true` | Empty |
| `<meta name="csrf-token" content="t0k">` | Removed |
| `<input type=checkbox value="yes">` | `value` kept |
| `<input type=TEXT>` | Judged as the browser reads it: lowercase |
| `<input type=" password">` | Not a valid type, so the browser shows a text field; treated as a password anyway (fail closed): the type is trimmed and lowercased before the check |
| `<select autocomplete="cc-exp-month">` | No `selected` attributes on its options |
| `<input autocomplete="off" type=password>` | Still no `value` |
| A secret in a frame or a shadow root | Removed the same way |

## Acceptance criteria

No planted secret string appears in any released file of the new tests, with `formText` false and true, except typed text that is not a secret when `formText` is true. The report lists what was removed. `make ci` passes.

## Tests

Core cases for every row and every list member (at least 40). Harness: planted secrets in markup through `pack` and the real verifier, and the static scan of the output for the planted strings (the B4c planted-secret check). Planted fault: remove the `cc-` rule and show the cc row fail.

## Verification

```sh
node --test packages/core/test/serialize-secrets.test.ts
make ci
```

## Docs to update

Plan section 5.6 (the names, once approved) and 9.2; `docs/agents/layout.md`; `packages/core/README.md`.

## Risks and open questions

- **Owner:** approve the lists above, and say whether a hidden input is removed whole or only its value. Our reading of "removed": whole for `hidden`, the value only for the rest.
- **Owner (in flight):** policy drops will get their own non-content loss codes. This todo uses `state-dropped` until that change lands; check its names before claiming this todo and use them.
- **Other secrets** (`data-token` attributes, tokens in inline text, API keys in markup) are out; the plan's limit applies.
- **`autocomplete` as a signal** misses fields that have none. A `type=password` never misses.

## Definition of done

- [ ] Claimed: first commit moved this file `ready/` -> `ongoing/`
- [ ] Follows the applicable guidelines
- [ ] Both `/code-review` rounds run per `AGENTS.md`; findings and fixes in commit messages
- [ ] `/write-readable-code` run if code changed; findings fixed or explained, listed in commit messages
- [ ] Prose drafted with `/writing` and reviewed with `/writing-review`
- [ ] `make check` and `make test` green
- [ ] Moved `ongoing/` -> `done/` in the last work commit; plan updated; Implementation Record added
