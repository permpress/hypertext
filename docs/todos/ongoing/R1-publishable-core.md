# R1: Make `@packmein/core` ready for a first publish

| Field | Value |
|---|---|
| ID | `R1` |
| Status | `ongoing` |
| Plan | [packmein v1](../../plans/packmein-v1.md), sections 6 (release) and 8 |
| Depends on | `B1` |
| ADRs | [0002](../../decisions/0002-mit-clean-implementation.md), [0004](../../decisions/0004-split-packages-under-packmein-scope.md) |
| Branch | `chore/publishable-core` |
| PR title | `chore(core): make @packmein/core ready to publish` |
| Size | M |
| PR | — |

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
| `docs/agents/*.md`, `AGENTS.md`, `README.md` | owner decision, command and layout rows |

## Steps

- [ ] Write the tests for the check and see them fail.
- [ ] Write the check, wire it into `check-code`, and see it fail on the unprepared core manifest.
- [ ] Prepare the manifest and README until the check passes.
- [ ] Verify publish and trusted-publisher steps against npm and pnpm documentation, and write the guide.
- [ ] Type-check and run a consumer of the packed tarball once by hand.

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

`node:test` cases in `scripts/test/` for each edge case, and one that packs the real core package.

## Verification

```sh
make ci
```

## Docs to update

`docs/agents/ci-and-release.md`, `docs/agents/commands.md`, `docs/agents/layout.md`, `AGENTS.md`, `README.md`, `docs/guides/README.md`.

## Risks and open questions

The version of the first publish is the owner's choice; the guide recommends one.

## Definition of done

- [ ] Claimed: first commit moved this file `ready/` -> `ongoing/`
- [ ] Follows the applicable guidelines
- [ ] Both `/code-review` rounds run per `AGENTS.md`; findings and fixes in commit messages
- [ ] `/write-readable-code` run if code changed; findings fixed or explained, listed in commit messages
- [ ] Prose drafted with `/writing` and reviewed with `/writing-review`
- [ ] `make check` and `make test` green
- [ ] Moved `ongoing/` -> `done/` in the last work commit; plan updated; Implementation Record added
