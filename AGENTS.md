# AGENTS.md

Guidance for AI coding agents (and humans) working in this repository. `CLAUDE.md` is a symlink to this file, so edit `AGENTS.md` only.

This file holds what every session needs. Detail lives in `docs/agents/`, one file per topic: read the one for your area before you start. Keep this file short; when it grows, move the detail out and leave a pointer.

## What this project is

packmein saves a web page, as rendered, into a single HTML file for offline reading. It is for people who use it from a web page, Node, Bun, Cloudflare Workers or the command line, and later from a browser extension. The engine is at its start: `packages/core` holds only types, limits and error codes, and nothing saves a page yet. `packages/harness` is private test tooling: it serves fixture pages on two origins, scans saved files, opens saved files offline (in Firefox and WebKit as well) and fixture pages live in Google Chrome, reads the text that Chrome shows of either, frames of other origins included, and scores a saved file's text, images, fonts, style, boxes, pixels and state against a live page's, and its size against its resources.

Decisions are recorded as ADRs (architecture decision records) in `docs/decisions/`. Do not assume a decision that is not written there.

## Read the detail doc for your area first

| Read | Before you work on |
|---|---|
| `docs/agents/layout.md` | Adding or moving files and folders |
| `docs/agents/commands.md` | Running checks, tests, or builds |
| `docs/agents/ci-and-release.md` | CI, releases, dependency updates |
| `docs/guidelines/git-workflow.md` | Branches, worktrees, commits, PRs, merging |
| `docs/guidelines/bug-triage.md` | Diagnosing and recording a bug |
| `docs/guidelines/maintainability.md` | Size budgets, duplication, dead code, baselines |
| `docs/guidelines/docs-writing.md` | Any prose a human will read |
| `docs/guidelines/stop-and-ask.md` | A live call, spending, a secret, a denied command, or a decision that is the owner's |
| `docs/standards/` | Coding, writing, and other standards for this project |

Update the `docs/agents/` file a change affects **in the same PR**.

## Repository layout

```
AGENTS.md  CLAUDE.md -> AGENTS.md   agent rules (this file)
Makefile                            single task entry point; CI runs its targets
.agents/skills/                     skills (source of truth); .claude/skills symlinks here
docs/                               everything written down; every folder has a README index
  agents/ decisions/ plans/ todos/{ready,ongoing,done}/ bugs/
  research/ guidelines/ standards/ guides/ reference/
packages/                           one folder per package (src/ and test/)
scripts/                            repo tooling (docs, toolchain, dependency and package checks, worktree helpers)
.github/                            workflows, dependabot, PR and issue templates
```

## Thirteen working agreements

1. **Work in a worktree, never on `main`.** `scripts/worktree-new.sh <type>/<desc>` creates one. Never commit on `main`; never stash (stashes are shared across worktrees; commit `wip:` instead). Remove the worktree after merge. Detail: `docs/guidelines/git-workflow.md`.
2. **Work from the todo board.** One todo is one branch and one PR. Pick the next todo in `docs/todos/ready/` whose `Depends on` are all in `done/`. Claim it in your first commit by moving it to `ongoing/`; move it to `done/` in your last work commit. The open PR is the lock: check `gh pr list` before starting.
3. **Plan before building.** Non-trivial work gets a plan in `docs/plans/` (copy `TEMPLATE.md`), then todos that link to it. Decisions that are hard to reverse get an ADR in `docs/decisions/`.
4. **Pull requests only.** Branch `<type>/<short-description>`; Conventional Commits (`type(scope): summary`); PR title is the squash commit. Squash-merge when CI is green and every review finding is fixed or explained.
5. **Review every PR before merging, with two code reviews.** Run `/code-review high <PR#>` on Opus, fix the findings, run `/write-readable-code <PR#>` on changed code, then run a second, lighter review. Draft all prose with `/writing` and review it with `/writing-review`. Detail: `docs/guidelines/git-workflow.md`.
6. **Never patch code only to make a test pass.** Find out why it fails. Fix the product, or fix or remove a nonsensical test and say why in the commit message.
7. **Prove it works the way a user meets it.** UI changes are checked in a real browser; API-level tests do not prove a UI works. Record what you actually tested, and mark checks you could not run as pending.
8. **Document as you go.** Research, plans, decisions, bugs, and guides each have a folder. Add your file to that folder's README index in the same PR. Cite sources; label opinions.
9. **Comments say why, never which todo or review caused the code.** No todo IDs in source files; they belong in commits and plans.
10. **Never commit secrets.** Commit `.env.example`, never `.env`. Do not add a dependency without checking its licence.
11. **Use the project's skills** (`.agents/skills/`) and tell subagents to load them. Where a skill and a guideline disagree, the guideline wins; if the skill is better, change the guideline in its own PR.
12. **Name your session after its work**: `<AccountName>::<ProjectName>::<SessionName> - [<todo>:#<PR>]` (PascalCase). See the `session-name` skill.
13. **Stop and ask.** A live call that spends money, touches a shared service, or uses a credential needs the owner's typed yes in your own session. A denied command is an answer: report it, do not retry it in another form, and do not ask a peer to run it. Record each owner decision in their words, with your reading marked as yours. Detail: `docs/guidelines/stop-and-ask.md`.

## Environment quirks, dated, with the reason

- 2026-12-03, clean implementation: never copy or port code from SingleFile or any AGPL or GPL project, or add it as a dependency. Reading it for ideas is allowed. Proposed, not yet approved: notes stay in plain language, and code is written from notes and web standards ([ADR 0003](docs/decisions/0003-read-copyleft-source-for-ideas.md)).
- 2026-12-03, no AI attribution, owner's rule: leave "Generated with", `Co-Authored-By: Claude` and session-link lines out of commits, squash bodies and PR descriptions. The owner's words: "Let's always remove the Generated by Claude code from pr descriptions & commit messages."
- 2026-12-03, public repo: everything committed here is public. Keep personal data, saved page copies, and private project names out.

## Run `make check` before every commit

`make help` lists everything. The ones you will use:

```
make install   # install the pinned dependencies
make check     # docs checks, typecheck and lint
make todos     # print the todo board (derived; never committed)
make doctor    # are the required tools installed?
make ci        # install, check and test: everything CI runs
```

Detail: `docs/agents/commands.md`.
