# R1: Make `@packmein/core` ready for a first publish

| Field | Value |
|---|---|
| ID | `R1` |
| Status | `done` |
| Plan | [packmein v1](../../plans/packmein-v1.md), sections 6 (release) and 8 |
| Depends on | `B1` |
| ADRs | [0002](../../decisions/0002-mit-clean-implementation.md), [0004](../../decisions/0004-split-packages-under-packmein-scope.md) |
| Branch | `chore/publishable-core` |
| PR title | `chore(core): make @packmein/core ready to publish` |
| Size | M |
| PR | [#20](https://github.com/permpress/packmein/pull/20) |

## Goal

The owner can publish `@packmein/core` by hand from a clean clone, and `make ci` fails when the packed package would hold the wrong files. Nothing is published by this todo.

## Context

- The owner said (2026-12-03): "yes, packmein is mine. we'll need to set up the packages". The record and our reading are in [ci-and-release](../../agents/ci-and-release.md).
- [Plan](../../plans/packmein-v1.md), section 6: the owner first publishes each package by hand, which trusted publishing needs.

## Scope

**In scope:** the core manifest, its README, the license in the tarball, a packed-file check and a guide to the owner's steps.

**Out of scope:** publishing, npm or GitHub settings, versioning tools and the release workflow (`R2`), and placeholder packages for planned names.

## Target files

| File | Change |
|---|---|
| `scripts/check-publishable.mjs`, `scripts/test/check-publishable.test.mjs` | (new) packs publishable packages locally and compares the file list; every other manifest stays private |
| `package.json`, `biome.json` | run and lint the check |
| `packages/core/package.json`, `packages/core/README.md` | public access, version, description, links; (new) README |
| `docs/guides/first-publish.md`, `docs/guides/README.md` | (new) the owner's steps |
| `docs/agents/*.md`, `AGENTS.md` | owner decision, command and layout rows |

## Steps

- [x] Write the tests for the check and see them fail.
- [x] Write the check, wire it into `check-code`, and see it fail on the unprepared core manifest.
- [x] Prepare the manifest and README until the check passes.
- [x] Verify publish and trusted-publisher steps against npm and pnpm documentation, and write the guide.
- [x] Type-check and run a consumer of the packed tarball once by hand.

## Edge cases (must be covered)

| Input | Expected |
|---|---|
| A packed list without `LICENSE` or `README.md` | The check fails and names the file |
| A test file or compiler configuration in the packed list | The check fails and names the file |
| A package outside the publish list without `"private": true`, the root included | The check fails |
| A publishable package marked private, or without public access | The check fails |
| An `exports` target that is not packed | The check fails |

## Acceptance criteria

`make ci` passes. Packing `@packmein/core` needs no network.

## Tests

`node:test` cases in `scripts/test/` for each edge case. `make check-code` packs the real core package.

## Verification

```sh
make ci
```

## Docs to update

`docs/agents/ci-and-release.md`, `docs/agents/commands.md`, `docs/agents/layout.md`, `AGENTS.md`, `docs/guides/README.md`, the plan.

## Risks and open questions

The version of the first publish is the owner's choice; the guide recommends one.

## Definition of done

- [x] Claimed: first commit moved this file `ready/` -> `ongoing/`
- [x] Follows the applicable guidelines
- [x] Both `/code-review` rounds run per `AGENTS.md`; findings and fixes in commit messages
- [x] `/write-readable-code` run if code changed; findings fixed or explained, listed in commit messages
- [x] Prose drafted with `/writing` and reviewed with `/writing-review`
- [x] `make check` and `make test` green
- [x] Moved `ongoing/` -> `done/` in the last work commit; plan updated; Implementation Record added

## Implementation Record (2026-12-03)

- **Built:** `scripts/check-publishable.mjs` with its tests, the core manifest at version 0.0.1 with public access, the package README and the [first publish guide](../../guides/first-publish.md).
- **Failing first:** the tests failed with the script missing. On the old manifest the check then reported the missing public access and README.
- **Sources ship:** the source maps hold no source text and point at `src/`. `engines` stays at Node 24 or later, the tested floor.
- **License:** `pnpm pack` adds the root `LICENSE`; a local `npm pack` of the package folder did not, so publishing uses `pnpm`.
- **Tried by hand:** packing with network denied; type-checking a consumer of the tarball under `nodenext` and `bundler` resolution; running it on Node and Bun.
- **After the first code review:** test helpers, benchmarks and fixtures under `src/` fail the check, and only `.ts` sources count. CI runs the code checks when a package README changes. `readPackages` moved to `scripts/read-packages.mjs`.
- **Guide changes from that review:** the tarball is packed and read before login, then published as a file. The default rollback is a fixed version plus deprecation. Unpublishing is kept for a leaked secret.
- **After the readability review:** names and comments were clarified and the file walk shared. Two faults it raised are fixed with tests: a pull request with no changed file ran the code checks, and output from a prepack script broke the file list. A source named `test-*` fails the check on purpose.
- **After the second code review:** test code is recognized by more names, in any letter case. They are `test`, `testing`, `spec`, `bench`, `benchmark`, `fixture` and `mock`, with their plurals, alone or last after `.`, `_` or `-`. A `test.`, `test_` or `test-` prefix and `__*__/` folders count too. Other names still pass. Every change under `packages/` runs the code checks. The guide logs in before `npm trust` and can be followed again for a later version.
- **Still open:** nothing is published. The owner's steps are in the guide, with unverified points listed there. The release workflow is `R2`.
