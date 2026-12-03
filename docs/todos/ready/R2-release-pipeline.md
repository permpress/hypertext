# R2: Publish releases from CI through npm trusted publishing

| Field | Value |
|---|---|
| ID | `R2` |
| Status | `ready` |
| Plan | [packmein v1](../../plans/packmein-v1.md), section 6 (release) |
| Depends on | `R1` |
| ADRs | [0004](../../decisions/0004-split-packages-under-packmein-scope.md) |
| Branch | `ci/r2-release-pipeline` |
| PR title | `ci: publish releases through npm trusted publishing` |
| Size | M |
| PR | — |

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
| `scripts/check-publishable.mjs` | expect `CHANGELOG.md` if it is packed |
| `.github/workflows/ci.yml` | run the code checks when a package README changes |
| `docs/agents/ci-and-release.md`, `docs/guidelines/git-workflow.md`, `docs/agents/layout.md` | describe the pipeline |

## Steps

- [ ] Read the current Changesets, npm and pnpm documentation. Record whether `pnpm publish` performs the trusted-publishing exchange at the pinned version, or whether the job must run `npm publish` on a tarball from `pnpm pack` (npm 11.5.1 or later).
- [ ] Add Changesets and one changeset for the next release.
- [ ] Write `release.yml`: trigger on push to `main`; one concurrency group that never cancels; `contents: read` by default.
- [ ] Version job: opens or updates the version pull request. Ask the owner for any repository setting or token it needs.
- [ ] Publish job: GitHub-hosted runner, `id-token: write` on this job only, no npm token, no dependency cache, `make ci` before publishing, then publish only versions the registry lacks.
- [ ] Ask the owner to configure the trusted publisher when the workflow is on `main` and a release is ready.

## Edge cases (must be covered)

| Input | Expected |
|---|---|
| A merge with no new version | Nothing is published |
| A failing check | Nothing is published |
| A rerun after a partial publish | Published versions are skipped |
| A pull request from a fork | The publish job cannot run |
| A pull request that changes only a package README | The packed-file check still runs |

## Acceptance criteria

A version pull request gets the required `gate` check. The first run publishes with provenance and no stored token.

## Tests

Script tests for any new script. The workflow itself is proven by the first real release, recorded with its run link.

## Verification

```sh
make ci
```

## Docs to update

`docs/agents/ci-and-release.md`, `docs/agents/layout.md`, `docs/guidelines/git-workflow.md` (releases).

## Risks and open questions

- A new trusted publisher expires unless it publishes within two days, so the owner configures it last.
- Unverified: pull requests opened with the default workflow token may not start CI, which the required `gate` check needs.
- A published version number cannot be used again.

## Definition of done

- [ ] Claimed: first commit moved this file `ready/` -> `ongoing/`
- [ ] Follows the applicable guidelines
- [ ] Both `/code-review` rounds run per `AGENTS.md`; findings and fixes in commit messages
- [ ] `/write-readable-code` run if code changed; findings fixed or explained, listed in commit messages
- [ ] Prose drafted with `/writing` and reviewed with `/writing-review`
- [ ] `make check` and `make test` green
- [ ] Moved `ongoing/` -> `done/` in the last work commit; plan updated; Implementation Record added
