# Commands

`make help` is the source of truth. CI runs `make check-docs`, `make check-code` and `make test`, so a green `make ci` means the same checks passed locally.

| Command | What it runs |
|---|---|
| `make check` | `check-docs` + `check-code` |
| `make check-docs` | `scripts/check-todos.mjs` (board consistency), `scripts/check-doc-indexes.mjs` (every doc is indexed), `scripts/check-fact-log.mjs` (fact-check logs are well formed) |
| `make check-code` | **Stub** until the stack is decided. Will hold typecheck, lint, duplication (`.jscpd.json` is ready: `npx jscpd .`) and dead-code checks |
| `make test` | The repo script tests in `scripts/test/`. There are no engine tests yet |
| `make fmt` | **Stub** |
| `make todos` | Prints the derived todo board |
| `make doctor` | Verifies required tools are installed |
| `make ci` | `check` + `test`: everything CI runs |

## Pin tool versions in one place

Pin runtimes and package managers in a file CI also reads (`.nvmrc`, `rust-toolchain.toml`, `packageManager` in `package.json`), and have `make doctor` verify them.
