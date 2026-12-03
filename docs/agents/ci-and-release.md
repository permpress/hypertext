# CI and release

## Principles

- CI calls the same `make` targets developers run.
- The `code` job installs pnpm, Node and Bun at the pinned versions (see [commands](commands.md)), then runs `make install`, `make check-code` and `make test`. The offline browser tests use the Google Chrome on the runner image: the job prints its version and installs no browser.
- **One aggregate gate job** (`gate`) is the only required status check in branch protection. Individual jobs can then change without editing the protection rule.
- Force pushes to `main` are disabled in branch protection, with an empty bypass list (owner, 2026-12-03: "let's remove this force push").
- Permissions default to `contents: read`; a job asks for more only when it needs it.
- Concurrency cancels superseded runs on a PR. Deploys are serialized and never cancelled.
- Every job has `timeout-minutes`.
- No retries in PR lanes: report flaky tests, do not hide them.
- Hangs are caught by the test runner's timeout, not by wall-clock assertions.

## Supply chain

- Pin actions: `gh actions-lock` records each tag's commit in `.github/workflows/actions.lock`. No CI job verifies it yet.
- Dependabot runs weekly for actions and npm with a seven-day cooldown, and `pnpm-workspace.yaml` sets the same minimum release age. It skips major updates of `@types/node`.
- Every audit or licence ignore carries a reason and a review date. A licence exception in `scripts/license-exceptions.json` also needs the owner's quoted yes.
- Workflows that handle untrusted PR code use `pull_request_target` only to read, never to run PR code; pass PR fields through `env:`, never `${{ }}` inside `run:`.
- Build with no secrets; deploy from `main` with the secrets.

## Releases

The owner has published `@packmein/core` by hand, and CI releases nothing yet. Each later package also needs one publish by hand, following the [first publish guide](../guides/first-publish.md).

- The owner's words, given without a question from us (2026-12-03): "We'll also set up the releases to be automatic when we get to that stage".
- Our reading (the owner may correct it): releases become automatic once the project starts releasing, and nothing is built before then.
- Asked whether releases may wait for a person's approval, as staged publishing does, the owner answered (2026-12-03): "the pipeline will perform releases".
- Our reading (the owner may correct it): CI publishes each release with nobody approving it. The plan therefore drops staged publishing. A bad version cannot be replaced under the same number, so the release checks must be able to stop it.
- Asked whether the `@packmein` npm scope is theirs, the owner answered (2026-12-03): "yes, packmein is mine. we'll need to set up the packages".
- Our reading (the owner may correct it): the owner holds the scope and does everything that needs the npm account. Agents make each existing package ready to publish. A planned package is still created only when its step starts, with no placeholder.
- The owner reported (2026-12-03): "publishing done".
- Our reading (the owner may correct it): `@packmein/core` 0.0.1 is on npm. We have not queried the registry to check.

Suggested for then: a changelog entry for each user-visible change, publishing through OIDC (OpenID Connect) trusted publishing instead of long-lived tokens, and one release at a time.

## `make check-code` checks what each package would publish

`scripts/check-publishable.mjs` lists the publishable packages and packs each one without uploading it. A tarball must hold the manifest, README, license, sources and built files, and nothing else. The sources ship because the source maps point at them. Every other manifest must stay private.

A source under `src/` counts as test code, and fails the check if packed, when its path matches one of these, in any letter case:

- A file name before `.ts`, or a folder name, is one of `test`, `tests`, `testing`, `spec`, `specs`, `bench`, `benchmark`, `benchmarks`, `fixture`, `fixtures`, `mock` or `mocks`.
- A file name before `.ts`, or a folder name, ends in one of those words after `.`, `_` or `-`, as in `page_spec.ts` or `page.fixture.ts`.
- A file or folder name starts with `test.`, `test_` or `test-`.
- A folder name starts and ends with two underscores, as in `__mocks__/`.

A real source may therefore not be named these ways: `openapi-spec.ts` fails too. Matching names is the limit of the check. `helpers.ts` or `pageTest.ts` passes, so keep test code out of `src/`.

A pull request that changes anything under `packages/` runs the code checks, Markdown included, because READMEs and sources ship.
