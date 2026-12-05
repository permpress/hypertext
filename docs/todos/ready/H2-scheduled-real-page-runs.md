# H2: Run real pages every night and report drift every week

> **On hold.** This todo cannot start until the Chrome and command line step has delivered a route that captures a real page and the egress tests of plan section 5.6. The todos are written (plan section 9.4): [C11b](C11b-cli-binary-and-output.md) delivers the `packmein` command and [C8c](C8c-egress-tests.md) the egress tests. Both are in `Depends on` below, with H1. This banner stays until all three are in `done/`, and it overrides `Depends on` until then (see the [todos README](../README.md)).

| Field | Value |
|---|---|
| ID | `H2` |
| Status | `ready` |
| Plan | [packmein v1](../../plans/packmein-v1.md), sections 7.3, 8 and 9.2 |
| Depends on | H1, C11b, C8c |
| ADRs | None |
| Branch | `ci/h2-scheduled-real-page-runs` |
| PR title | `ci: run real pages nightly and report drift weekly` |
| Size | M |
| PR | — |

## Goal

Add two GitHub Actions workflows that run the real-page runner of [H1](H1-real-page-runner.md): a nightly run under Node and Bun, and a weekly run that reports drift and never blocks. Plan section 8: "Pull requests run `make ci` and fixtures. Nightly jobs run real pages under Node and Bun. A weekly live run reports drift without blocking."

## Context

- [Plan](../../plans/packmein-v1.md) section 8: the schedule, quoted above. Section 7.3: real-page runs keep only addresses and scores.
- [H1](H1-real-page-runner.md): the `real-run` command, the result file and its parser, the gates, the politeness rules and the proxy. This todo schedules it and does not change it, apart from a report command (below).
- `.github/workflows/ci.yml` and `release.yml`, and `docs/agents/ci-and-release.md`: the repository's pins, permissions, timeouts and supply-chain rules, which these workflows follow.
- `.github/workflows/actions.lock`: written by `gh actions-lock`. It records each action tag's commit for each workflow file. No CI job verifies it yet.
- `docs/guidelines/stop-and-ask.md`: a live call to third-party sites needs the owner's typed yes.

## Scope

**In scope:** two workflows; a harness command that turns a result file into a workflow summary and compares it with an earlier one; the lock file; a test of the workflows' permissions; the documentation of failures.

**Out of scope:** the runner and its result format (H1); the Chrome and command line step; any stored page copy; a dashboard or long-term score history; a required status check for these runs.

## Decisions this todo writes down

All of these are proposals, to be confirmed in review. The owner's open questions are in the last section.

### Two workflow files, each with its own trigger

| | Nightly | Weekly drift |
|---|---|---|
| File | `real-pages-nightly.yml` | `real-pages-weekly.yml` |
| Schedule (UTC) | `17 3 * * *` | `41 4 * * 1` |
| Also | `workflow_dispatch` with `limit` (a number of pages) | `workflow_dispatch` with `limit` |
| Runtimes | Node and Bun, a matrix of two jobs that run one after the other (`max-parallel: 1`) and do not cancel each other | Node |
| Runner flags | `--live --gate none` at first | `--live --gate none` always |
| Red when | the exit code of `real-run` is 1, 3 or 4 (invalid, gate in force not met, incomplete full list) | exit 1 or 4; never for drift, and never for a gate |
| Artifact | `real-run-nightly-<runtime>`, 30 days | `real-run-weekly` (the result and the comparison), 90 days |
| Tells a person | the red run | a comment on one tracking issue |

Both workflows share one `concurrency` group, `real-pages`, so the Node job, the Bun job and the weekly run never load a host at the same time, which keeps H1's rate limits true across runners. GitHub keeps one waiting run per group and replaces an older waiting run with a newer one. A weekly run that waits behind a Monday nightly run (up to about five hours) can therefore be dropped by a manual dispatch. This is acceptable for a nightly run, and a reason to dispatch the weekly run by hand only when no run is waiting. The minutes are off the hour on purpose: many schedules fire at the top of an hour, and GitHub may delay or drop them. No trigger is `pull_request`, `pull_request_target`, `push` or `workflow_run`: a pull request, and so a fork, cannot start either workflow, and neither is a required check. The `gate` job of `ci.yml` stays the only required check.

### Only one job can write, and page content cannot reach it

- Top level of each file: `permissions: contents: read`. The `run` job gets nothing more, apart from `actions: read` in the weekly file to fetch the baseline, and no secret. `actions/checkout` runs with `persist-credentials: false`. The `GITHUB_TOKEN` is not passed to a step that runs the runner.
- Reason: the run job loads untrusted pages in Chrome and runs a route's code. If a page escaped Chrome, it would find a read-only token for a public repository and nothing else. This is the argument of `docs/agents/ci-and-release.md`: "Build with no secrets".
- The weekly workflow has a second job, `report`, with `issues: write` and nothing else. Its permissions are `contents: read` and `issues: write`. It checks out the repository, downloads the artifact into an empty folder outside the checkout (`${{ runner.temp }}/in`), reads only the files `real-run.json` and `drift.json` by exact name, ignores any other file, and runs `scripts/real-pages-comment.mjs`, which has no dependency and needs no install. The script accepts only finite numbers and verdicts from a fixed list. It prints an address only if the address is in the checked-out `pages.json`, never one from the artifact. It writes strings without backticks or line breaks, caps the length and posts with `gh issue comment --body-file`. A page, or a Chrome that a page escaped, can forge numbers at worst. It cannot place text, links or mentions in a public comment, or replace the script.
- Each job has `timeout-minutes`, and each workflow has `concurrency` with `cancel-in-progress: false`, because a half run is not worth keeping.
- Each job checks `github.repository == 'permpress/packmein'`, so a fork that enables Actions does not run 720 page loads a night.

### Pins follow the repository's rule

- The workflows use only the actions that `ci.yml` or `release.yml` already pin: `actions/checkout@v7.0.1`, `actions/setup-node@v7.1.0`, `oven-sh/setup-bun@v2.2.0`, `pnpm/action-setup@v6.1.1`, `actions/upload-artifact@v7.0.2` and `actions/download-artifact@v8.0.2`. No new action means no new age check.
- After editing the workflows, run `gh actions-lock` and commit the changed `.github/workflows/actions.lock`. Do not edit it by hand. Dependabot already updates actions weekly with a seven-day cooldown. The `actions-lock` job of `ci.yml` runs `gh actions-lock --verify` on every pull request, so a workflow that the lock file does not match turns `gate` red.
- Node, Bun and pnpm versions come from `.nvmrc`, `.bun-version` and `package.json`, as in `ci.yml`.
- The runner's Chrome is the one on the `ubuntu-24.04` image, as in `ci.yml`. The runner reads the browser's version into the result (`run.chrome`), with `node`, `bun` and `image` beside it, so that a change in a score can be tied to a new Chrome.

### Results go to a summary and an artifact, never to a stored copy

- The **workflow summary** (`$GITHUB_STEP_SUMMARY`): gates, counts, the `fail` and `review` addresses with their lowest scores, skipped pages by reason, and the Chrome, commit and list hash. `real-report` writes it from the result file in the run job, never from hand-built shell strings.
- One **artifact** per run with `real-run.json` (and `drift.json` in the weekly run), uploaded with `if: always()` and `if-no-files-found: warn`, so that a crash still uploads what exists. The runner's temporary folder is deleted by the runner; the workflow also removes it in a last step that always runs, so no saved page stays on the runner.
- No page copy, screenshot, log of page text or cache leaves the runner. Workflow logs are public in a public repository, so the runner logs addresses and scores only.

### The weekly run reports drift against the previous weekly run

- `real-report --previous <file>` compares two result files: pages whose verdict changed, pages that became `blocked`, `robots` or `no-reference`, the change of each share, and the median change in output size and in time. It lists a change as **site drift** when the route version, `node`, `bun`, `chrome` and `image` fields of the two runs are equal. Otherwise it says **possible engine or browser change**. The commit is not compared, since it differs almost every week. The list is compared page by page: an entry in one list only is shown as added or removed.
- The comparison runs in the `run` job, which has `actions: read` for this one download. The baseline is the artifact of the last weekly run that used the full list, with no `limit`. `gh run list --workflow real-pages-weekly.yml --event schedule --branch main --status success` finds it. A test dispatch is never the baseline. The first run has none and says so. Artifacts expire after 90 days, so a longer gap also has none.
- Plan section 7.2's rows "median growth over 5% fails a pull request" and "paired time over 20% worse fails a pull request" compare runs. This todo only reports them. Making them fail a pull request is not built and not asked for here.

### A person is told without blocking a merge

- **Nightly:** a failed run notifies the person who last changed the schedule line, and after a re-enable the person who re-enabled it, depending on that person's notification settings (GitHub's documented behaviour, to confirm). The run is red only for an invalid run, an incomplete run of a full list, or a gate that is in force. Until the Chrome step passes its gate, `--gate none` keeps results green. Email is therefore not the only way: the weekly issue is the other.
- **Weekly:** the `report` job keeps one open issue titled "Real-page drift" with the label `drift`. It adds a comment when a verdict changed or a share moved by more than 2 points, and stays silent otherwise. A person closes the issue when handled. The owner creates the label once.
- Neither run appears in branch protection, so neither can block a merge.

### Time and cost limits keep a run inside its job

- Each job has `timeout-minutes: 150` and the runner has `--budget 120m`, so the runner stops starting pages and still writes its file before the job would be killed. Pages not started are `not-run`. A run of the full list with fewer than 100 judged pages is incomplete and red; a run with `limit` is neither and reports no gate result.
- Until the time per page is measured, the figures here are guesses. Per page the runner makes three reference loads, three routes of up to 60 s and six offline openings, with at least 10 s of spacing per host, so 120 pages may need 2 to 3 hours at two pages at once. The first dispatch with `limit` measures it. Then set `--budget`, and `timeout-minutes` below GitHub's limit of 360 for a hosted job. If the full list cannot finish, shrink the nightly list (Bun on a sample) before accepting a red run every night.
- Standard runners are free for public repositories. If the repository becomes private, the nightly matrix costs up to 2 jobs by 2.5 hours a night, about 150 hours a month, plus the weekly run; recheck before that change.
- Two pages run at once (`--pages-at-once 2`), so Chrome processes contend less with the 60 s gate: time and memory in the result are still noisy and are recorded, not gated.
- GitHub turns off scheduled workflows in a public repository after 60 days without repository activity (as of December 2026; to confirm). A disabled schedule cannot report itself, so the guide says how to turn the schedules back on, and the owner checks the Actions page when a month passes without a summary.

### A failing site never fails a run, and a failing runner always does

| What fails | What happens |
|---|---|
| One site (blocked, slow, gone, robots) | The page gets an outcome in the result. The run stays green. A page `blocked` is listed in the summary as one to remove from the list |
| The route fails for every page | A valid run with a 0% pass share and a 0% capture share. Green with `--gate none`; red with a gate in force |
| The runner crashes or the browser will not start | Red. The artifact step still runs and uploads what exists. The summary says the run is invalid |
| The network is down (more than 10% of pages have no reference) | The run is invalid and red, and says so: the cause is the runner's network and not the capture engine |
| Chrome or Node or Bun is missing from the image | Red at the setup step, before any page loads |
| The job passes its time limit | Red. The runner's own budget should end it first |
| The Bun job fails after the Node job passed | Each job reports on its own; the Node job stays green |
| The `report` job fails | The run keeps its own verdict; the failed report shows as red on that job only |

## Target files

| File | Change |
|---|---|
| `.github/workflows/real-pages-nightly.yml` | (new) schedule, dispatch, a Node and Bun matrix, summary and artifact |
| `.github/workflows/real-pages-weekly.yml` | (new) `run` job with `actions: read`, then the `report` job with `issues: write` |
| `.github/workflows/actions.lock` | regenerated by `gh actions-lock` |
| `packages/harness/src/real-report.ts` | (new) `renderSummary`, `compareRuns` over parsed results |
| `packages/harness/src/real-report-cli.ts` | (new) the `real-report` command: `--summary`, `--previous` |
| `scripts/real-pages-comment.mjs` | (new) dependency-free: posts the weekly comment from numbers and addresses of `pages.json` only |
| `packages/harness/package.json` | script `"real-report": "node src/real-report-cli.ts"` |
| `packages/harness/test/real-report.test.ts` | (new) |
| `scripts/test/real-pages-workflows.test.mjs` | (new) checks the workflows' text, with no dependency |
| `docs/agents/ci-and-release.md` | a section on the scheduled runs |
| `docs/guides/real-page-runs.md` | (from H1) how to read the summary, re-enable a schedule, remove a page |

## Steps

- [ ] Write `real-report.ts` and its tests first, over small result files made by hand.
- [ ] Write the nightly workflow. Pass `${{ matrix.runtime }}` and `${{ inputs.limit }}` through `env:`, never inside `run:`.
- [ ] Write the weekly workflow with its two jobs.
- [ ] Run `actionlint .github/workflows/*.yml` and `gh actions-lock`. Commit the lock file.
- [ ] Write `scripts/test/real-pages-workflows.test.mjs`. For both files it asserts that:
  - top-level permissions are `contents: read` only, and each job's permissions are exactly those named above;
  - no `secrets.` appears, and no trigger is a pull request, `push` or `workflow_run`;
  - every job has `timeout-minutes` and the repository check;
  - only the `report` job holds `issues: write`, and it downloads outside the checkout and runs no `make` or `pnpm` command;
  - the only uploaded paths are `real-run.json` and `drift.json`.
- [ ] Ask the owner for a typed yes before the first dispatch. Give the numbers: a full nightly run is about 1,440 page loads (two runtimes, 120 pages, six loads each) and a weekly run 720, from GitHub's runners to third-party sites, no cost. Dispatch each workflow once with `limit` of 5, then once in full. A schedule starts only after the files are on `main`.
- [ ] Ask the owner to create the `drift` label.
- [ ] Update the docs below.

## Edge cases (must be covered)

| Input | Expected |
|---|---|
| A result file with a field outside the schema | `real-report` refuses it and writes nothing to the summary |
| No previous result (first run, or an expired artifact) | The report says "no earlier run" and lists no drift |
| Equal route version, runtimes, Chrome and image; one page changes verdict | Reported as site drift |
| A different Chrome version | Reported as possible engine or browser change |
| Two results with different lists | Pages in one list only are shown as added or removed, not as drift; other pages compare as usual |
| An incomplete run (budget ended) | Marked incomplete at the top of the summary; no drift comment |
| `limit` given by dispatch | Used; the run is marked as a partial list and reports no gate result |
| A workflow edited to add `secrets.` or `pull_request` | The workflow test fails |
| An artifact naming an address that is not in `pages.json`, or a string with markdown or `@name` | The comment script leaves it out |
| An artifact with extra files, one named `pages.json` or `real-pages-comment.mjs` | Ignored: only the two named files are read, from outside the checkout |
| The previous weekly run was a `limit` dispatch | It is not used as the baseline |

## Acceptance criteria

- `actionlint` reports nothing, and the workflow test passes in `make test`.
- The nightly workflow, dispatched with `limit: 5` after the route exists, runs on both runtimes, uploads the result file only, and writes a summary.
- The weekly workflow, dispatched twice, reports "no earlier run" the first time and a comparison the second.
- No file of a real page is on the runner after the run, checked in the last step by listing the temporary folder.
- Neither workflow is a required check; branch protection is unchanged.
- A forged `real-run.json` in a test cannot put an address, link or mention in the issue comment.
- Not claimed here: any real-page result before the route exists.

## Tests

`node:test` for `real-report.ts` with hand-made result files, at least one case per row of the edge cases table that concerns it. The workflow test reads the YAML as text, like `scripts/test/check-ci-changes.test.mjs`, and needs no network. The scheduled behaviour can be tried only on GitHub, after merge, by dispatch.

## Verification

```sh
actionlint .github/workflows/*.yml
gh actions-lock
git diff --exit-code .github/workflows/actions.lock
gh actions-lock --verify
node --test scripts/test/real-pages-workflows.test.mjs
pnpm --filter @packmein/harness exec node --test test/real-report.test.ts
make ci
gh workflow run real-pages-nightly.yml -f limit=5   # after merge and the owner's yes
```

## Docs to update

`docs/agents/ci-and-release.md` (a section on scheduled runs; its supply-chain list names `ci.yml` and `release.yml` as the locked files), `docs/agents/commands.md` (`real-report`), `docs/guides/real-page-runs.md`, `docs/todos/ready/README.md` and plan sections 8 and 9.2.

## Risks and open questions

**Risks**

- **Schedules are best effort.** GitHub may delay or skip them and turns them off in a quiet public repository. The weekly report shows the date of the last run.
- **A red nightly every night is ignored.** Hence `--gate none` until the Chrome step meets its gate, and a gate only when the owner says it is in force.
- **The runner's Chrome and network change under us.** The image's Chrome moves without a pull request, and drift may be that and not a site. The report separates the two as far as it can.
- **Public logs and issues.** Addresses and scores are public. The list is public already.

**Open questions for the owner**

1. Should a gate failure turn the nightly run red once the Chrome step is done, or stay a summary? Proposed: red once the owner declares the gate in force.
2. Is one tracking issue the right way to be told, or an email, or something else? An issue needs `issues: write` in a separate job.
3. May the weekly run use a newer Chrome than the image's, to see drift early? That needs a new action or a download step, and a seven-day age check.
4. Does the nightly run need both runtimes on every page, or only a sample under Bun? Full cost is two jobs of up to 2.5 hours.
5. SingleFile is not run in CI (H1 keeps it local). Does the owner want that to change, given its licence and that its browser has no egress policy of ours?
6. Is a 90-day artifact the right memory, or should scores be kept in the repository (addresses and scores are allowed)? A commit per run would add noise.

**Not decided by this todo, and not decidable yet**

- The exact route command and flags the workflows pass: the Chrome step's todos set them.
- Whether GitHub notifies the person who last edited the cron line for a failed scheduled run, and the 60-day rule (both as of December 2026). Confirm in GitHub's documentation when building.
- Whether the harness's scoring can run under Bun. The nightly matrix runs the route under Bun and the scoring under Node.

## Definition of done

- [ ] Claimed: first commit moved this file `ready/` -> `ongoing/`
- [ ] Follows the applicable guidelines
- [ ] Both `/code-review` rounds run per `AGENTS.md`; findings and fixes in commit messages
- [ ] `/write-readable-code` run if code changed; findings fixed or explained, listed in commit messages
- [ ] Prose drafted with `/writing` and reviewed with `/writing-review`
- [ ] `make check` and `make test` green
- [ ] Moved `ongoing/` -> `done/` in the last work commit; plan updated; Implementation Record added
