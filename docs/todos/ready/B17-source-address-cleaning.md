# B17: Remove credentials and token parameters from recorded and retained addresses

| Field | Value |
|---|---|
| ID | `B17` |
| Status | `ready` |
| Plan | [packmein v1](../../plans/packmein-v1.md), sections 5.4, 5.6 and 9.2 (row 11 onward); decision D27 |
| Depends on | B9c |
| ADRs | None |
| Branch | `feat/b17-source-address-cleaning` |
| PR title | `feat(core): remove credentials and token parameters from recorded and retained addresses` |
| Size | M planned (about 200 lines of source, 350 of tests); expect L |
| PR | — |

## Goal

Meet the one 5.6 rule that no todo owns: "credentials and known token parameters are removed from the recorded source address and retained links". After this todo one cleaning function handles the report's `url`, `finalUrl` and each resource `url`, and every `href` the serializer keeps on `a` and `area`. The report says that something was cleaned and never repeats the value.

## Context

- Plan section 5.6, "Addresses". Section 5.4: `Report.url`, `finalUrl` and `resources[].url`.
- [B9a](../done/B9a-serializer-documents.md): `isKeptLinkAddress` keeps fragments and `http`, `https`, `mailto`, `tel` links; `linkAddress` rewrites fragments inside frames. [B9c](../done/B9c-spooling-packer.md): `PackOptions.url` goes into the report unchanged. The file itself records no source address today.
- [B10](B10-page-walker-and-bundle.md): the walker resolves `href` on `a` and `area` through the saved getter, so records hold absolute addresses that can carry credentials and tokens.
- A frame record's `url` and each resource request are needed unclean by the host to fetch; only what reaches the report or the file is cleaned.
- D27: a loss that follows policy is informational.

## Scope

**In scope:** `cleanAddress` in core; its use in `serialize.ts` (links) and `pack.ts` (report); the parameter list; a loss code for a cleaned address; planted tokens in the harness.

**Out of scope:** tracking parameters such as `utm_*` (not secrets, not in the plan); secrets in page text; removing links; fragments that are plain ids; the host's own copy of the source address, which it needs to fetch.

## Target files

| File | Change |
|---|---|
| `packages/core/src/address.ts` | (new) `cleanAddress(address): { address: string; removed: string[] } \| undefined`; `undefined` for text that is not an address |
| `packages/core/src/rules.ts` | `TOKEN_PARAMETERS`, the list |
| `packages/core/src/serialize.ts` | clean each kept `href` and count the removals |
| `packages/core/src/pack.ts`, `report.ts`, `losses.ts` | clean `url`, `finalUrl` and each resource `url` in the report; add `'address-cleaned'` to `LOSS_CODES`, classified `false` |
| `packages/core/test/address.test.ts` | (new) |
| `packages/harness/test/hostile-cases.ts`, `hostile-run.ts` | planted credentials and tokens in links and report fields, expected absent from the file and the report |
| `docs/agents/layout.md`, `packages/core/README.md` | document |

## What it does (proposals; the list needs the owner)

- **Credentials.** The `user:password@` part of an `http` or `https` address is removed.
- **Parameters.** A query parameter is removed when its name, compared case-insensitively after percent-decoding, is in `TOKEN_PARAMETERS`: `access_token`, `id_token`, `refresh_token`, `token`, `auth`, `authorization`, `api_key`, `apikey`, `password`, `passwd`, `secret`, `client_secret`, `signature`, `sig`, `x-amz-signature`, `x-amz-credential`, `x-amz-security-token`, `x-goog-signature`, `sessionid`, `session_id`, `sid`, `jsessionid`, `otp`, `reset_token`, `csrf_token`, `xsrf_token`, `_token`. The `code` and `key` names are too common to remove; whether to include them is an open question.
- **Fragment.** A fragment that reads as a parameter list holding a listed name (an OAuth implicit-flow reply, `#access_token=...`) is removed whole.
- **Path parameters.** `;jsessionid=...` in a path segment is removed.
- **Report.** The loss `address-cleaned` names parameter names and counts, never values: `access_token (2), userinfo (1)`.
- **Failure.** Text that is not an address is left to the existing rules for links and omitted from the report field.
- **Implementation.** String-level: `tsconfig.base.json` sets `lib` to `es2024` only, so core has no `URL`. The parser splits at the first `#`, then the first `?`; the authority runs from `//` to the next `/`, `?` or `#`; userinfo is everything before the last `@` in it. Brackets of an IPv6 host are not validated. A string with no `scheme:` is not an address, and `cleanAddress` returns `undefined`.

## Steps

- [ ] Research the list: RFC 6749 and 6750 names, AWS Signature Version 4 query names, Google Cloud signed URLs, Azure shared access signatures, Rails, Django, ASP.NET. Record sources in the PR, and drop names with no source. Read lists from copyleft projects for ideas only (ADR 0003), and write our own.
- [ ] Write `cleanAddress` and the list as data; test each member and the near misses.
- [ ] Apply it in the serializer and the packer.
- [ ] Add planted tokens to the harness; show them absent from files and reports.
- [ ] Update docs.

## Edge cases (must be covered)

| Input | Expected |
|---|---|
| `https://user:pw@example.com/a` | `https://example.com/a` |
| `https://example.com/?a=1&access_token=x&b=2` | `https://example.com/?a=1&b=2` |
| `...?ACCESS_TOKEN=x` and `...?%61ccess_token=x` | Both removed |
| `...?token=a&token=b` | Both removed |
| `...?only_token=1` or `...?tokens=1` | Kept (not an exact name) |
| `https://example.com/#access_token=x&state=y` | `https://example.com/` |
| `https://example.com/#section-2` | Unchanged |
| `https://example.com/a;jsessionid=ABC?x=1` | `https://example.com/a?x=1` |
| `mailto:a@example.com?subject=Hi` | Unchanged |
| `not an address` | `undefined`; the serializer's existing rules decide (relative links are already dropped) |
| A link whose only query is a token | `https://example.com/a`, no trailing `?` |
| A `Report.url` with credentials | Cleaned; `address-cleaned` in `losses`; status stays `complete` |
| A cleaned address whose value would appear in the loss detail | Never; names only |

## Acceptance criteria

No planted credential or token string appears in any file or report of the new tests. The loss lists names and counts only. `make ci` passes.

## Tests

Core cases for each list member, each shape of fragment and each row above (at least 45). Harness: planted tokens in link `href`s, in `PackOptions.url` and in resource urls, with the static scan and a check on the report text. The harness measures do not move: no text, resource, box, pixel or state score depends on a link's query, and the todo says so. Planted fault: remove `x-amz-signature` from the list and show its case fail.

## Verification

```sh
node --test packages/core/test/address.test.ts
make ci
```

## Docs to update

Plan sections 5.4 and 5.6 (name the list), `docs/agents/layout.md`, `packages/core/README.md`.

## Risks and open questions

- **Owner:** approve the list, and decide on `code`, `key` and `state` (common names, real secrets in some flows). Our reading: leave them out.
- **A cleaned link may stop working**, for example a signed download. The plan accepts it; the report says so by name.
- **Loss code.** D32's `-by-policy` codes cover dropped elements and attributes, not cleaned addresses, so `address-cleaned` is a new informational code. The owner may prefer another name.
- **Not decided:** whether the host's source address in the Chrome step is cleaned before it is stored by an app.

## Definition of done

- [ ] Claimed: first commit moved this file `ready/` -> `ongoing/`
- [ ] Follows the applicable guidelines
- [ ] Both `/code-review` rounds run per `AGENTS.md`; findings and fixes in commit messages
- [ ] `/write-readable-code` run if code changed; findings fixed or explained, listed in commit messages
- [ ] Prose drafted with `/writing` and reviewed with `/writing-review`
- [ ] `make check` and `make test` green
- [ ] Moved `ongoing/` -> `done/` in the last work commit; plan updated; Implementation Record added
