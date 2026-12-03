# B2: Fail the build on unused code, duplication and forbidden licenses

| Field | Value |
|---|---|
| ID | `B2` |
| Status | `done` |
| Plan | [packmein v1](../../plans/packmein-v1.md), sections 6 and 9.2 |
| Depends on | B1 |
| ADRs | [0002](../../decisions/0002-mit-clean-implementation.md), [0004](../../decisions/0004-split-packages-under-packmein-scope.md) |
| Branch | `ci/b2-dependency-gates` |
| PR title | `ci: gate unused code, duplication, licenses and package direction` |
| Size | M |
| PR | [#11](https://github.com/permpress/packmein/pull/11) |

## Goal

Add the checks that keep packages small, one-directional and license-clean.

## Context

- [Plan](../../plans/packmein-v1.md), section 10, "The owner approved the plan": allowed licenses. Section 6: what each package may depend on.
- `.jscpd.json` already holds the duplication settings.

## Scope

**In scope:** knip, jscpd, a license allow-list script and a package-direction check.

**Out of scope:** Vulnerability advisories and release tooling.

## Target files

| File | Change |
|---|---|
| `knip.json` | (new) |
| `scripts/check-licenses.mjs` | (new) reads `pnpm licenses list --json` |
| `scripts/license-exceptions.json` | (new, empty) each entry needs the owner's quoted yes, a reason and a review date |
| `scripts/check-package-direction.mjs` | (new) each package may depend only on the packages listed under Needs in plan section 6; the private `harness` may depend on any workspace package and none may depend on it; other unlisted packages fail |
| `scripts/test/check-licenses.test.mjs, check-package-direction.test.mjs` | (new) |
| `Makefile` | add all four to `check-code` |

## Steps

- [x] Allow MIT, ISC, BSD-2-Clause, BSD-3-Clause, Apache-2.0, 0BSD, CC0-1.0 and BlueOak-1.0.0. Unlicense and MPL need the owner's yes.
- [x] Check development and runtime dependencies alike.
- [x] Write each script test first, with a planted violation.

## Edge cases (must be covered)

| Input | Expected |
|---|---|
| A dependency licensed `GPL-3.0` | Fails, naming the package |
| A missing or unreadable license | Fails |
| `(MIT OR GPL-3.0)` | Passes, because one allowed choice exists |
| `MIT AND GPL-3.0` | Fails |
| An exception without the owner's yes, a reason or a date, or past its date | Fails |
| `core` depending on `@packmein/browser` | Fails |

## Acceptance criteria

`make check-code` runs all four checks and each planted violation fails.

## Tests

Script tests with fixture JSON; no network.

## Verification

```sh
make ci
```

## Docs to update

`docs/agents/commands.md`, `docs/agents/layout.md` and `AGENTS.md` where commands or folders change.

## Risks and open questions

The list of allowed licenses is the owner's; do not widen it without a yes.

## Definition of done

- [x] Claimed: first commit moved this file `ready/` -> `ongoing/`
- [x] Follows the applicable guidelines
- [x] `/code-review` run per `AGENTS.md`; findings and fixes in commit messages
- [x] `/writing-review` run on any prose
- [x] `make check` and `make test` green
- [x] Moved `ongoing/` -> `done/` in the last work commit; plan updated; Implementation Record added

## Implementation Record (2026-12-03)

- **Built:** knip 6.48.0, jscpd 5.4.3, `scripts/check-licenses.mjs` and `scripts/check-package-direction.mjs`, all part of `make check-code`.
- **Departure from the todo:** development tools from outside the workspace are not held to the plan's table. Dependencies must be exact versions or `workspace:*`, so no alias or link can disguise one.
- **Added after review:** the license check reads every workspace package and each manifest's declared license. Exceptions name a version, expire within a year, and fail when unused. Knip lists the real script entries.
- **Tried by hand:** an unused file and a duplicated function each failed the gate. License and direction faults are planted in the script tests.
- **Still open:** the license check sees only packages installed for the running platform, so binaries for other platforms go unread. An exception for one platform's binary would fail as unused on the others. Import cycles and relative imports across packages are left to review.
