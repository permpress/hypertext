# B1: Set up the pnpm workspace, the core package and real code checks

| Field | Value |
|---|---|
| ID | `B1` |
| Status | `done` |
| Plan | [packmein v1](../../plans/packmein-v1.md), sections 6 and 9.2 |
| Depends on | None |
| ADRs | [0002](../../decisions/0002-mit-clean-implementation.md), [0004](../../decisions/0004-split-packages-under-packmein-scope.md) |
| Branch | `build/b1-workspace-core` |
| PR title | `build: add the pnpm workspace, core package and code checks` |
| Size | M |
| PR | [#10](https://github.com/permpress/packmein/pull/10) |

## Goal

Replace the stub code checks with a pnpm workspace that typechecks, lints and tests one package, `@packmein/core`, on Node and Bun.

## Context

- [Plan](../../plans/packmein-v1.md), section 6: the approved stack and package layout.
- [Maintainability](../../guidelines/maintainability.md): exact pins, release age and size budgets.

## Scope

**In scope:** the workspace, compiler settings, Biome, Make targets, CI toolchain setup and one real export from core.

**Out of scope:** knip, jscpd and licenses (B2); record and report types (a later todo); publishing.

## Target files

| File | Change |
|---|---|
| `package.json, pnpm-workspace.yaml, .npmrc` | (new) private root; `packageManager` pinned; exact versions; minimum release age |
| `.nvmrc, .bun-version` | (new) Node 24 and a pinned Bun |
| `tsconfig.base.json` | (new) strict, erasable syntax only |
| `biome.json` | (new) lint, format, size limits |
| `packages/core/package.json, tsconfig.json` | (new) `@packmein/core`, no browser or Node types |
| `packages/core/src/errors.ts, src/index.ts` | (new) error codes from plan section 5.4 |
| `packages/core/test/errors.test.ts` | (new) |
| `Makefile` | real `check-code`, `fmt`, `test`; `doctor` checks pnpm, Node and Bun versions |
| `.github/workflows/ci.yml, actions.lock` | install pinned pnpm, Node and Bun, then frozen install; regenerate the lock with `gh actions-lock` |
| `.github/dependabot.yml` | enable npm weekly with a 7-day cooldown |

## Steps

- [x] Read current releases of TypeScript, Biome, pnpm and Bun; pin exact versions at least a week old and record them in the pull request.
- [x] Add the root files and `packages/core`.
- [x] Export `ERROR_CODES` (the eight codes in plan section 5.4), the type `ErrorCode`, and `class PackmeinError extends Error { readonly code: ErrorCode }`.
- [x] Compile core with `lib` limited to the language, so that `document` and `process` fail to typecheck.
- [x] Wire `check-code` to `tsc` and Biome, and `test` to `node --test` plus `bun test` for packages, keeping the script tests.
- [x] Update CI so the `code` job installs the toolchain and runs both targets.

## Edge cases (must be covered)

| Input | Expected |
|---|---|
| Source in core that names `document` or `process` | Typecheck fails |
| An `enum` or parameter property | Typecheck fails |
| `bun` missing locally | `make doctor` says so |

## Acceptance criteria

`make ci` passes locally and in CI from a clean clone. `pnpm --filter @packmein/core build` emits JavaScript and type declarations.

## Tests

`node:test` cases for the error class under Node and Bun. Try each edge case once by hand and record it in the pull request.

## Verification

```sh
make doctor
make ci
pnpm --filter @packmein/core build
```

## Docs to update

`docs/agents/commands.md`, `docs/agents/layout.md` and `AGENTS.md` where commands or folders change.

## Risks and open questions

TypeScript 7.0 may not yet suit a tool; the plan names TypeScript 6 as the fallback.

## Definition of done

- [x] Claimed: first commit moved this file `ready/` -> `ongoing/`
- [x] Follows the applicable guidelines
- [x] `/code-review` run per `AGENTS.md`; findings and fixes in commit messages
- [x] `/writing-review` run on any prose
- [x] `make check` and `make test` green
- [x] Moved `ongoing/` -> `done/` in the last work commit; plan updated; Implementation Record added

## Implementation Record (2026-12-03)

- **Built:** the pnpm workspace, `@packmein/core` with `PackmeinError`, Biome with size limits, real make targets, `scripts/check-toolchain.mjs` and CI setup.
- **Pins:** pnpm 12.23.0, TypeScript 7.0.2, Biome 2.6.9, `@types/node` 24.19.4, Bun 1.4.4, Node 24 or later; `pnpm/action-setup` 6.1.1, `oven-sh/setup-bun` 2.2.0.
- **Deviations:** no `.npmrc`; pnpm reads these settings from `pnpm-workspace.yaml`. `make ci` now installs first.
- **Tried by hand:** `document`, `process`, a `node:fs` import, an `enum` and a parameter property in core each failed the typecheck; `make doctor` without Bun named it; a 103-line function failed lint.
- **Added after review:** a check against reference directives in core, lint warnings as errors, a build and import step, and packed sources for source maps.
- **Still open:** future core types such as `AbortSignal` are not in the language library and need a declared choice. The older files in `scripts/` are not linted, and no script is typechecked.
