# CI and release

## Principles

- CI calls the same `make` targets developers run.
- The `code` job installs pnpm, Node and Bun at the pinned versions (see [commands](commands.md)), then runs `make install`, `make check-code` and `make test`. The offline browser tests use the Google Chrome on the runner image: the job prints its version and installs no browser.
- **One aggregate gate job** (`gate`) is the only required status check in branch protection. Individual jobs can then change without editing the protection rule.
- Force pushes to `main` are disabled in branch protection, with an empty bypass list (owner, 2026-12-03: "let's remove this force push").
- Permissions default to `contents: read`; a job asks for more only when it needs it.
- Concurrency cancels superseded runs on a PR. Releases are serialized and never cancelled.
- Every job has `timeout-minutes`.
- No retries in PR lanes: report flaky tests, do not hide them.
- Hangs are caught by the test runner's timeout, not by wall-clock assertions.

## Supply chain

- Pin actions: `gh actions-lock` records each tag's commit in `.github/workflows/actions.lock`, for `ci.yml` and `release.yml`. No CI job verifies it yet. A new action version is at least seven days old.
- Dependabot runs weekly for actions and npm with a seven-day cooldown, and `pnpm-workspace.yaml` sets the same minimum release age. It skips major updates of `@types/node`.
- Every audit or licence ignore carries a reason and a review date. A licence exception in `scripts/license-exceptions.json` also needs the owner's quoted yes.
- Workflows that handle untrusted PR code use `pull_request_target` only to read, never to run PR code; pass PR fields through `env:`, never `${{ }}` inside `run:`.
- Build with no secrets; deploy from `main` with the secrets.

## Releases

`.github/workflows/release.yml` releases from `main`. The owner has published `@packmein/core` by hand, and each later package also needs one publish by hand, following the [first publish guide](../guides/first-publish.md). The workflow publishes nothing until the owner configures the trusted publisher on npmjs.com.

### How a release runs

1. A change that users should see adds a changeset: `pnpm exec changeset` writes a file in `.changeset/`. Every `@packmein` package shares one version (the `fixed` group in `.changeset/config.json`), and the private harness is never versioned or published.
2. On each push to `main`, the `version` job opens or updates one "chore(release): version packages" pull request that raises the versions and writes each `CHANGELOG.md`. The changelog stays out of the tarball, because `files` lists only `dist` and `src`.
3. Merging that pull request pushes to `main` again. The `publish` job runs `node scripts/release.mjs check`, which asks the npm registry whether each publishable package's version exists. If every version exists, the job stops and publishes nothing. Otherwise it runs `make ci`, and only then `node scripts/release.mjs publish`.
4. `scripts/release.mjs publish` asks the registry again for each missing version, runs `pnpm pack` and publishes the tarball with `npm publish --provenance`. A rerun after a partial publish therefore skips what went out, and a registry answer other than 200 or 404 stops the run.

Why `npm publish` and not `pnpm publish`: npm's trusted publishing page names only `npm publish`, and pnpm's publish page documents provenance under trusted publishing but not the identity-token exchange, so we do not rely on it. The job packs with `pnpm`, which adds the root `LICENSE`, and publishes that file with `npm` 11.5.1 or later; the job fails first if the runner's npm is older.

### Why the release job is built this way

- `permissions` default to `contents: read`. Only `publish` has `id-token: write`, and only `version` has `contents: write` and `pull-requests: write`.
- The workflow runs on `push` to `main` only, so a pull request from a fork cannot start it, and both jobs check the repository name.
- One `release` concurrency group never cancels a running release. GitHub may replace a run that is still waiting with a newer one; that run builds the newest `main` and publishes every missing version.
- The publish job caches no dependencies, stores no npm token, and runs `make ci` before it publishes.
- The check script pairs with `make check-code`, which also fails if `.changeset/config.json` is not public or leaves a publishable package out of the `fixed` group.

### What the owner must do

These are repository and npm settings, which agents do not change:

- Allow Actions to create pull requests: in the repository's **Settings**, **Actions**, **General**, turn on "Allow GitHub Actions to create and approve pull requests". It is off today, and the `version` job cannot open its pull request without it.
- Make the version pull request run CI: a pull request opened with the default `GITHUB_TOKEN` does not start other workflows, so the required `gate` check never reports. Our reading of GitHub's documented behaviour, not tried here. Options are to give the `changesets/action` step a token from a GitHub App or a fine-grained token, or to close and reopen the pull request by hand. Choosing is the owner's.
- Configure the trusted publisher on npmjs.com last, as the [first publish guide](../guides/first-publish.md) says, because it expires unless a publish succeeds within two days. The first run on `main` after this workflow merges will try `@packmein/core` 0.0.1, which the registry lacked on 2026-12-03 (it listed only 0.0.0 and 0.0.0-stage), and will fail at the publish step until the publisher exists. Rerun the job once it does.

- The owner's words, given without a question from us (2026-12-03): "We'll also set up the releases to be automatic when we get to that stage".
- Our reading (the owner may correct it): releases become automatic once the project starts releasing, and nothing is built before then.
- Asked whether releases may wait for a person's approval, as staged publishing does, the owner answered (2026-12-03): "the pipeline will perform releases".
- Our reading (the owner may correct it): CI publishes each release with nobody approving it. The plan therefore drops staged publishing. A bad version cannot be replaced under the same number, so the release checks must be able to stop it.
- Asked whether the `@packmein` npm scope is theirs, the owner answered (2026-12-03): "yes, packmein is mine. we'll need to set up the packages".
- Our reading (the owner may correct it): the owner holds the scope and does everything that needs the npm account. Agents make each existing package ready to publish. A planned package is still created only when its step starts, with no placeholder.
- The owner reported (2026-12-03): "publishing done".
- Our reading (the owner may correct it): `@packmein/core` 0.0.1 is on npm. We have not queried the registry to check.


## `make check-code` checks what each package would publish

`scripts/check-publishable.mjs` lists the publishable packages and packs each one without uploading it. A tarball must hold the manifest, README, license, sources and built files, and nothing else. The sources ship because the source maps point at them. Every other manifest must stay private.

A source under `src/` counts as test code, and fails the check if packed, when its path matches one of these, in any letter case:

- A file name before `.ts`, or a folder name, is one of `test`, `tests`, `testing`, `spec`, `specs`, `bench`, `benchmark`, `benchmarks`, `fixture`, `fixtures`, `mock` or `mocks`.
- A file name before `.ts`, or a folder name, ends in one of those words after `.`, `_` or `-`, as in `page_spec.ts` or `page.fixture.ts`.
- A file or folder name starts with `test.`, `test_` or `test-`.
- A folder name starts and ends with two underscores, as in `__mocks__/`.

A real source may therefore not be named these ways: `openapi-spec.ts` fails too. Matching names is the limit of the check. `helpers.ts` or `pageTest.ts` passes, so keep test code out of `src/`.

A pull request that changes anything under `packages/` runs the code checks, Markdown included, because READMEs and sources ship.
