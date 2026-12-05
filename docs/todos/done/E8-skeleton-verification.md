# E8: Find out whether the packer can verify a skeleton, and whether whole bytes can be verified in Chrome

> Decided: see D20 in the [plan](../../plans/packmein-v1.md).

| Field | Value |
|---|---|
| ID | `E8` |
| Status | `done` |
| Plan | [packmein v1](../../plans/packmein-v1.md), sections 5.2 and 9.1 |
| Depends on | None |
| ADRs | [0005](../../decisions/0005-verify-saved-files-in-a-browser.md) |
| Branch | `docs/e8-skeleton-verification` |
| PR title | `docs(research): record E8 skeleton verification results` |
| Size | M |
| PR | [#41](https://github.com/permpress/packmein/pull/41) |

## Goal

Answer the first open question of [B9c](../ready/B9c-spooling-packer.md): does the packer verify a skeleton, with short tokens in place of base64 data (design A), or the whole bytes with a size cap (design B)?

## Context

- [Large page memory](../../research/capture-engine/large-page-memory.md): the removal of base64 before parsing proved unsafe, with two bypass inputs, and the tokens repair is "proposed and untested".
- [Hostile round trip](../../research/capture-engine/hostile-round-trip.md): the review inputs and the data-related cases.
- [Browserless verification](../../research/capture-engine/browserless-verification.md): the closing of E7, which this experiment follows.
- B9a to B9d: the exact design of the tokens, the packer and the verifier.

## Scope

**In scope:** throwaway code on `spike/e8-skeleton-verification` (a serializer, a packer and a verifier written from the todos, attacks, generators, and a large-output benchmark), and a results page.

**Out of scope:** engine code, any change to a package, a deployed test.

## Target files

| File | Change |
|---|---|
| `spikes/skeleton-verification/ on the spike branch` | (new, never merged) the throwaway serializer, packer, verifier, attacks and benchmark |
| `docs/research/capture-engine/skeleton-verification.md` | (new) results |
| `docs/todos/ready/B9a` to `B9e` | the recommendation and what to build under it |

## Steps

- [x] Implement the skeleton serializer, token replacer and verifier exactly as B9a to B9d describe them.
- [x] Attack them with E4's two bypass inputs, E2's review inputs, hostile cases involving `data:` addresses, tokens lost, repeated, moved and forged, CSS `url()` contexts and `srcdoc` nesting, plus generated pages and mutations.
- [x] Load everything released with the file's policy removed in Chrome 158, Firefox and WebKit, against a sinkhole, and compare the loaded tree with the intended one.
- [x] Verify whole outputs of 10 to 600 MiB in Chrome by several transfer routes; record time and peak memory of Node and Chrome and where each fails.
- [x] Recommend A, B or a mix; list what B9a to B9d and plan 5.2 change under each.

## Edge cases (must be covered)

| Input | Expected |
|---|---|
| Both E4 bypass inputs, as strings and as raw bytes | Strings inert; raw bytes rejected |
| The three E2 review inputs | Rejected as bytes; inert as page text |
| SVG or HTML inside `data:`, a token inside an attribute that changes meaning, a value that closes a quote or a comment | Rejected or inert |
| A token lost, repeated, moved, swapped or forged by page text | Rejected by the replacer's checks or the verifier |
| CSS `url()` and `srcdoc` nesting | Inert, or rejected |
| A 200 MiB output verified in Chrome | Time, memory and the limits where it fails recorded |

## Acceptance criteria

Pass: nothing the skeleton verifier releases runs code or makes a request when the final bytes are loaded with the policy removed, and the replacer's checks catch every lost, duplicated, moved or forged token. A bypass found is a valid result. The result states pass, fail or partly, the recommendation, and what was not tested.

## Tests

None committed to `main`; the experiment is its own check.

## Verification

```sh
make check-docs
make ci
```

## Docs to update

The results page, the research README, the plan (5.2, 9.1, 9.2), and B9a to B9e.

## Risks and open questions

Passing generated and hand-built tests is not a proof. The owner has not yet chosen between A and B; the todos carry the recommendation as "recommended, awaiting owner".

## Definition of done

- [x] Claimed: first commit moved this file `ready/` -> `ongoing/` (the file was created in `done/`, as no todo existed before the experiment)
- [x] Follows the applicable guidelines
- [x] Both review rounds run per `AGENTS.md` (first on Opus); findings and fixes in commit messages
- [x] `/write-readable-code` not needed: no code reaches `main`
- [x] Prose drafted with `/writing` and reviewed with `/writing-review`
- [x] `make check` and `make test` green
- [x] Moved `ongoing/` -> `done/` in the last work commit; plan updated; Implementation Record added

## Implementation Record (2026-12-04)

- **Built:** throwaway code on branch `spike/e8-skeleton-verification` (commit `8887bc8`); [results](../../research/capture-engine/skeleton-verification.md).
- **Verdict:** partly: the skeleton design passes once four hardening changes are made; partly for the replacer's own checks (the drafted ones caught 11 of 28 token attacks, an anchored check 27, the verifier the rest). Whole bytes verified in Chrome up to 500 MiB by a loopback fetch; failures at 100 MiB in one message, 200 MiB in `setDocumentContent` (Chrome exited) and above 512 MiB (no decoding).
- **Evidence:** 131 hand-built attacks (none active once the anchor and strict scan were on; as drafted, five released files were active), 1,500 generated pages and 6,000 skeleton mutants (34 changed skeletons released, none active), 14 CSS cases, three engines.
- **Found on the way:** the drafted verifier scan accepts any `data:` address in a loading attribute; a token prefix checked string by string can be forged by text around a dropped element; the anchor of the CSS case needs its own end characters.
- **Recommendation (the owner decides):** A with the nonce prefix, an anchored token check and the allowlist scan. Written into B9a to B9e as "recommended, awaiting owner".
- **Not tested:** the in-page route, Workers and Browser Run, real pages, media decoder flaws, variance across runs, real clicks, name lookups, any proof.
- **Reviews:** `/write-readable-code` not run, as no code reached `main`. Review rounds are listed in the PR.
- **Still open:** the owner's choice in B9c, a test of the in-page route, and a deployed test.
