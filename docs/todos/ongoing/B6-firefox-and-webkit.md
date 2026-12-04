# B6: Run the offline checks in Firefox and WebKit

| Field | Value |
|---|---|
| ID | `B6` |
| Status | `ongoing` |
| Plan | [packmein v1](../../plans/packmein-v1.md), sections 7 and 9.2 |
| Depends on | B4c |
| ADRs | None |
| Branch | `test/b6-firefox-webkit` |
| PR title | `test(harness): run offline checks in Firefox and WebKit` |
| Size | M |
| PR | — |

## Goal

Open every correct and faulty file in the Firefox and WebKit test builds as well as Chromium.

## Context

- [Offline output](../../research/capture-engine/offline-output.md): how the engines differ.
- [Chromium offline run](../done/B4b-offline-browser.md): name lookups could not be observed behind its sinkhole.

## Scope

**In scope:** both engines in the offline run and in CI.

**Out of scope:** release browsers and mobile.

## Target files

| File | Change |
|---|---|
| `packages/harness/src/open-offline.ts` | accept an engine name |
| `packages/harness/test/offline.test.ts` | run the cases in each engine |
| `.github/workflows/ci.yml` | install both pinned builds |

## Steps

- [ ] Restore Firefox speculative connections, which the test build turns off.
- [ ] Read each engine's console policy messages and, where available, resolver log.
- [ ] Look for a way to observe Chrome's name lookups without sending any; if none is found, keep the static scan as their only check.
- [ ] Record every case an engine cannot observe.

## Edge cases (must be covered)

| Input | Expected |
|---|---|
| A plain link in Firefox without the lookup tag | Lookup reported, or recorded as unobservable |
| Remote `srcset` in Firefox | Fails |
| A signal one engine lacks | Listed as not checked, never silently passed |

## Acceptance criteria

Correct files pass and faulty files fail in each engine, apart from listed gaps.

## Tests

`node:test` with fixtures, offline; one case per edge case.

## Verification

```sh
make ci
```

## Docs to update

`docs/agents/commands.md` where commands change, and the plan.

## Risks and open questions

Browser test builds are not release browsers; record which ran.

## Definition of done

- [ ] Claimed: first commit moved this file `ready/` -> `ongoing/`
- [ ] Follows the applicable guidelines
- [ ] Both `/code-review` rounds run per `AGENTS.md`; findings and fixes in commit messages
- [ ] `/write-readable-code` run if code changed; findings fixed or explained, listed in commit messages
- [ ] Prose drafted with `/writing` and reviewed with `/writing-review`
- [ ] `make check` and `make test` green
- [ ] Moved `ongoing/` -> `done/` in the last work commit; plan updated; Implementation Record added
