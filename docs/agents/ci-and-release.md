# CI and release

## Principles

- CI calls the same `make` targets developers run.
- The `code` job installs pnpm, Node and Bun at the pinned versions (see [commands](commands.md)), then runs `make install`, `make check-code` and `make test`.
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

Nothing is released yet.

- The owner's words, given without a question from us (2026-12-03): "We'll also set up the releases to be automatic when we get to that stage".
- Our reading (the owner may correct it): releases become automatic once the project starts releasing, and nothing is built before then.
- Open question: the v1 plan proposes staged publishing, where a person approves each release. The owner has not said whether "automatic" allows that step.

Suggested for then: a changelog entry for each user-visible change, publishing through OIDC (OpenID Connect) trusted publishing instead of long-lived tokens, and one release at a time.
