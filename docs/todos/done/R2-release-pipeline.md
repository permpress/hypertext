# R2: Publish releases from CI through npm trusted publishing

| Field | Value |
|---|---|
| ID | `R2` |
| Status | `done` |
| Plan | [packmein v1](../../plans/packmein-v1.md), section 6 (release) |
| Depends on | `R1` |
| ADRs | [0004](../../decisions/0004-split-packages-under-packmein-scope.md) |
| Branch | `ci/r2-release-pipeline` |
| PR title | `ci: publish releases through npm trusted publishing` |
| Size | M |
| PR | pending |

## Goal

Merging a version pull request publishes the changed packages from GitHub Actions, with no stored npm token and no per-release approval.

## Context

- [CI and release](../../agents/ci-and-release.md): the owner's words, including "the pipeline will perform releases".
- [First publish guide](../../guides/first-publish.md): what the owner does on npmjs.com, and the documented limits of trusted publishing.
- [npm trusted publishing](https://docs.npmjs.com/trusted-publishers): `id-token: write`, GitHub-hosted runners, exact `repository.url`.

## Scope

**In scope:** Changesets with one shared version, `.github/workflows/release.yml`, and the docs for both.

**Out of scope:** any publish by hand, npm account settings and GitHub settings (the owner's), and new packages.

## Target files

| File | Change |
|---|---|
| `.changeset/config.json`, `package.json`, `pnpm-lock.yaml` | (new) Changesets, exact pin at least seven days old; public access; every `@packmein` package shares one version; the private harness is never published |
| `.github/workflows/release.yml`, `.github/workflows/actions.lock` | (new) version pull request and publish jobs |
| `scripts/check-publishable.mjs`, `scripts/release.mjs` | check the Changesets config; decide, pack and publish (a CHANGELOG is not packed, so no expectation was added) |
| `docs/agents/ci-and-release.md`, `docs/guidelines/git-workflow.md`, `docs/agents/layout.md` | describe the pipeline |

## Steps

- [x] Read the current Changesets, npm and pnpm documentation. Record whether `pnpm publish` performs the trusted-publishing exchange at the pinned version, or whether the job must run `npm publish` on a tarball from `pnpm pack` (npm 11.5.1 or later).
- [x] Add Changesets and one changeset for the next release.
- [x] Write `release.yml`: trigger on push to `main`; one concurrency group that never cancels; `contents: read` by default.
- [x] Version job: opens or updates the version pull request. Ask the owner for any repository setting or token it needs.
- [x] Publish job: GitHub-hosted runner, `id-token: write` on this job only, no npm token, no dependency cache, `make ci` before publishing (done in a separate read-only `build` job, so the publish job runs no repository code), then publish only versions the registry lacks and this push set.
- [ ] Ask the owner to configure the trusted publisher when the workflow is on `main` and a release is ready. (asked in the final report; the owner's step)

## Edge cases (must be covered)

| Input | Expected |
|---|---|
| A merge with no new version | Nothing is published |
| A failing check | Nothing is published |
| A rerun after a partial publish | Published versions are skipped |
| A pull request from a fork | The publish job cannot run |

## Acceptance criteria

A version pull request gets the required `gate` check. The first run publishes with provenance and no stored token.

## Tests

Script tests for any new script. The workflow itself is proven by the first real release, recorded with its run link.

## Verification

```sh
make ci
```

## Docs to update

`README.md` (install; no change needed), `docs/agents/ci-and-release.md`, `docs/agents/layout.md`, `docs/guidelines/git-workflow.md` (releases).

## Risks and open questions

- A new trusted publisher expires unless it publishes within two days, so the owner configures it last.
- Unverified: pull requests opened with the default workflow token may not start CI, which the required `gate` check needs.
- A published version number cannot be used again.

## Definition of done

- [x] Claimed: first commit moved this file `ready/` -> `ongoing/`
- [x] Follows the applicable guidelines
- [x] Both `/code-review` rounds run per `AGENTS.md`; findings and fixes in commit messages
- [x] `/write-readable-code` run if code changed; findings fixed or explained, listed in commit messages
- [x] Prose drafted with `/writing` and reviewed with `/writing-review`
- [x] `make check` and `make test` green
- [x] Moved `ongoing/` -> `done/` in the last work commit; plan updated; Implementation Record added

## Implementation Record (2026-12-03)

- **Built:** Changesets 3.0.3 (the newest, 3.1.0, was six days old), `.changeset/config.json` and one changeset, `.github/workflows/release.yml` (jobs `version`, `build`, `publish`), `scripts/release.mjs` with tests, a Changesets check in `scripts/check-publishable.mjs`, and the docs in [CI and release](../../agents/ci-and-release.md), the git workflow, the layout and the first publish guide. `README.md` needed no change: its install text stays true.
- **`pnpm publish` or `npm publish` (Step 1):** npm's trusted publishing page requires npm 11.5.1 or later and names only `npm publish`. pnpm's publish page says pnpm attaches provenance under trusted publishing but does not say pnpm exchanges the identity token, and `pnpm publish` of a tarball is untested here. Decision (ours, a proposal): `pnpm pack`, then `npm publish <tarball> --provenance`, with a version check for npm. Not proven until the first real release.
- **CHANGELOG:** after `changeset version`, `pnpm pack` leaves `CHANGELOG.md` out because `files` lists `dist` and `src`, and `check-publishable` still passes, so no expectation was added.
- **`@changesets/cli` and a glob:** `fixed: [["@packmein/*"]]` crashes Changesets because the private harness has no version, so the group names `@packmein/core`. The check in `check-publishable.mjs` fails if a publishable package is missing from it.
- **After the first code review (security and general, Opus):** `make ci` first ran in the job holding `id-token: write`, so the workflow now builds in a read-only `build` job and a `publish` job only downloads tarballs and runs `npm publish`. Only a version that this push set is published, so merging with an unpublished 0.0.1 publishes nothing, and an older run cannot ship a later commit. Publishing below the registry's `latest` is refused. `registry-url` was dropped, registry reads skip caches, and each package packs into its own folder. A further bug found while checking the split (pack before install) is fixed.
- **Proposals, not decisions:** keep tag pins as `ci.yml` does, with commits in `actions.lock` (a full commit pin for `changesets/action`, `pnpm/action-setup` and `oven-sh/setup-bun` is stricter); no git tags or GitHub releases yet; pre-release versions are unsupported (the script rejects them).
- **Registry on 2026-12-03:** `@packmein/core` lists 0.0.0 and 0.0.0-stage, not 0.0.1, while the manifest says 0.0.1. The first changeset therefore releases 0.0.2.
- **Owner must do:** allow Actions to create pull requests (off today); decide how the version pull request gets the `gate` check (a pull request from `GITHUB_TOKEN` does not start CI; unverified here); configure the trusted publisher on npmjs.com last, with `npm publish` allowed and the workflow file `release.yml`. No npm token was added and no setting changed.
- **Unproven:** the workflow has not run. Its acceptance (a version pull request with `gate`, the first publish with provenance) needs the owner's steps and the first real release, to be recorded with its run link.
