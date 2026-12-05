# C11b: Run the real capture from the `packmein` command, to a file or standard output

| Field | Value |
|---|---|
| ID | `C11b` |
| Status | `ready` |
| Plan | [packmein v1](../../plans/packmein-v1.md), sections 5.2, 5.5, 8 and 9.4 (row C11b) |
| Depends on | C11a, C7b, C10 |
| ADRs | None |
| Branch | `feat/c11b-cli-binary` |
| PR title | `feat(cli): add the packmein binary with file and standard output` |
| Size | S (planned 200 lines with tests) |
| PR | — |

## Goal

Make `packmein <url> -o out.html` work on Node and Bun: the executable, the real `capture`, the file or stream sink, and clean handling of signals. The command is the route that [H1](H1-real-page-runner.md) runs as a program, so it must be usable from a script with no terminal.

## Context

- Plan section 5.5: `-o <file|->`, exit codes. Section 5.2: "A caller that streams output receives it only after verification." C9a: `fileSink` and `streamSink`; `pack` writes to the sink only after verification.
- Plan section 8 gate: "Fixtures on Node 24, 26 and Bun". The command runs under `node` and `bun`; H1's runner starts it with a `--runtime` flag and a script path.
- C7b: all four cookie options. C10: large skeletons. C11a: arguments and exit codes.
- `docs/agents/ci-and-release.md`: packages are private until the owner says otherwise; no changeset (D23).

## Scope

**In scope:** `src/main.ts` with the shebang entry; `bin` in the manifest; the real sinks; `AbortController` on `SIGINT` and `SIGTERM`; standard output discipline; end-to-end tests that run the built command as a child process on fixtures; a Bun run.

**Out of scope:** installing the command globally or publishing it (the owner's call, D23); Windows; a progress display.

## Target files

| File | Change |
|---|---|
| `packages/cli/src/main.ts` | (new) entry: wires `process.argv`, `process.stdout`, `process.stderr` and signals into `run` |
| `packages/cli/package.json` | `bin: { "packmein": "./dist/main.js" }`; `smoke` script |
| `packages/cli/test/process.test.ts` | (new) spawns the built command |
| `packages/harness/test/cli-fixtures.test.ts` | (new) the fixtures through the command; scores equal to `capture()`'s |
| `knip.json` | add `packages/cli/test/fake-main.ts` to the entries (it is spawned, not imported) |
| `packages/harness/package.json` | `@packmein/cli` as a dependency |
| `docs/agents/commands.md`, `packages/cli/README.md` | how to run it |

## Steps

- [ ] `main.ts`: begin with `#!/usr/bin/env node` (works for `bun dist/main.js` as well). Build an `AbortController`; on the first `SIGINT` or `SIGTERM` abort it with a reason (the capture ends with `ABORTED`, cleanup runs, exit 1); on the second signal kill the process group of Chrome if the node package exposes it, then exit at once. Do not install handlers when the module is imported by a test.
- [ ] Choose the sink: `-o -` gives `streamSink(process.stdout)`; anything else `fileSink(path)`. With `-o -`, nothing else is ever written to standard output: messages go to standard error, and a failed capture writes no byte to standard output. A test with a failing verification asserts standard output is empty.
- [ ] If standard output is a terminal and `-o -` is given, refuse with exit 64 ("refusing to write a web page to a terminal"; proposal).
- [ ] `EPIPE` on standard output (the reader left): stop, clean up, exit 1 with one line on standard error.
- [ ] A final `process.exitCode = code` and a return, not `process.exit` in the middle of cleanup (stdout may not be flushed), except for the second-signal case.
- [ ] Tests: spawn `node dist/main.js` with the fixture server running (loopback, so `--allow-private-network`), assert the exit code, the file, the report, stdout and stderr; repeat once with `bun`.
- [ ] Run the fixtures through the command and assert the scores equal those of `capture()` for the same fixture (they are the same code; the test catches wiring errors such as an option dropped on the way).

## Edge cases (must be covered)

| Input | Expected |
|---|---|
| `packmein <fixture> -o out.html --allow-private-network` | Exit 0; the file passes the offline check |
| The same without `--allow-private-network` (the fixture is on loopback) | Exit 1, `BLOCKED_ADDRESS` on standard error; no file |
| `-o -` to a pipe | The file's bytes on standard output; nothing else; exit 0 |
| `-o -` to a terminal | Exit 64 |
| `-o -` and a failed verification | Standard output empty; exit 1 |
| A partial fixture (an image over `resourceBytes`, so `oversized`) | Exit 2; the file is written; the report says `partial` |
| `--report r.json` on success, partial and failure | Report on the first two; the failure form on the third |
| SIGINT during navigation | Exit 1 with `ABORTED`; no Chrome process and no temporary folder is left |
| A second SIGINT | Chrome's process group is killed; exit at once |
| The reader of `-o -` closes the pipe midway | Exit 1; no unhandled `EPIPE`; cleanup done |
| `--cookie-file` with a planted value, and a failing capture | The value is nowhere in the output |
| Run under `bun` | Same results as under `node`, or the difference is listed in the README |
| `--version` | Prints the package version |

## Acceptance criteria

The built command passes every fixture through `node` and `bun`, with the exit codes of plan section 5.5. A killed run leaves nothing behind. Standard output holds the page and only the page with `-o -`.

## Tests

`packages/cli/test/process.test.ts` (at least 8 child-process cases with no Chrome: a test entry file, `test/fake-main.ts`, calls `run` with a fake `capture`, and the test spawns that file) and `packages/harness/test/cli-fixtures.test.ts` (at least 6 cases with Chrome, on Node, one on Bun). Planted fault: write a progress line to standard output, and show that the `-o -` byte-equality test fails.

## Verification

```sh
pnpm --filter @packmein/cli build
node --test packages/harness/test/cli-fixtures.test.ts
bun test packages/harness/test/cli-fixtures.test.ts
make ci
```

## Docs to update

`packages/cli/README.md`, `docs/agents/commands.md`, `docs/agents/layout.md`, plan section 9.4. No changeset (D23).

## Risks and open questions

1. **The second-signal kill.** Killing Chrome's group from the CLI needs the node package to export a way to do it, which widens its surface. If that is not wanted, the CLI relies on Chrome leaving when its pipes close (it does on process death, but helpers may linger, as the harness found).
2. **A terminal check on standard output.** Ours. Some people pipe to `less`; a terminal check only fires on a real TTY.
3. **First release.** This is the first thing a person can run. Making it public, publishing it or adding a changeset is the owner's decision (plan section 8: the first release follows this step; `docs/agents/ci-and-release.md`: other manifests stay private); nothing here does it.

## Definition of done

- [ ] Claimed: first commit moved this file `ready/` -> `ongoing/`
- [ ] Follows the applicable guidelines
- [ ] Both `/code-review` rounds run per `AGENTS.md`; findings and fixes in commit messages
- [ ] `/write-readable-code` run if code changed; findings fixed or explained, listed in commit messages
- [ ] Prose drafted with `/writing` and reviewed with `/writing-review`
- [ ] `make check` and `make test` green
- [ ] Moved `ongoing/` -> `done/` in the last work commit; plan updated; Implementation Record added
