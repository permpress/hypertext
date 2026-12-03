# Layout

One line per top-level path. There are no source folders yet.

| Path | What it holds |
|---|---|
| `docs/` | Everything written down; see [docs/README.md](../README.md) |
| `scripts/` | Repo tooling: todo board, doc-index and fact-log checks, fact-log tests, worktree helpers |
| `.github/` | Workflows, dependabot, PR and issue templates |
| `.agents/skills/` | Skills; `.claude/skills` symlinks here |
| `.claude/` | Shared agent permission settings and the skills symlink |
| `AGENTS.md`, `CLAUDE.md` | Agent rules; `CLAUDE.md` is a symlink |
| `README.md`, `CONTRIBUTING.md`, `SECURITY.md`, `LICENSE` | Project front matter; MIT license |
| `Makefile` | Task entry point |
| `.editorconfig`, `.gitattributes`, `.gitignore`, `.jscpd.json` | Editor, Git and duplication-check configuration |
| `.env.example` | Environment variables the code reads (none yet) |

## One home per concept

- One home per concept: search before writing a helper or a doc.
- A new top-level folder needs a row here and, if it is a design choice, an ADR.
