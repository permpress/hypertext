# One task entry point. CI runs these targets; `make ci` runs all of them locally.

.PHONY: help install check check-docs check-code fmt test todos doctor ci

help: ## List targets
	@grep -E '^[a-z-]+:.*##' $(MAKEFILE_LIST) | awk -F':.*## ' '{printf "  make %-12s %s\n", $$1, $$2}'

install: ## Install the pinned dependencies
	@echo "==> Install the pinned dependencies"
	pnpm install --frozen-lockfile

check: check-docs check-code ## Docs and code checks

check-docs: ## Todo board, doc index, and fact-check log checks (no network, no build)
	@echo "==> Check the todo board, the doc indexes and the fact log"
	node scripts/check-todos.mjs
	node scripts/check-doc-indexes.mjs
	node scripts/check-fact-log.mjs

check-code: ## Typecheck and build packages; lint, unused code, duplication, dependency and license checks
	@echo "==> Typecheck, build, lint, unused code, duplication, dependency and license checks"
	pnpm run check-code

fmt: ## Format and apply safe lint fixes
	pnpm run fmt

test: ## Script tests, then package tests on Node and on Bun
	@echo "==> Script tests"
	node --test scripts/test/*.test.mjs
	@echo "==> Package tests on Node"
	node --test "packages/*/test/**/*.test.ts"
	@echo "==> Package tests on Bun"
	bun test ./packages

todos: ## Print the todo board (derived, never committed)
	node scripts/check-todos.mjs --board

doctor: ## Check that required tools are installed at the pinned versions
	@command -v git >/dev/null || (echo "missing: git" && exit 1)
	@command -v gh  >/dev/null || (echo "missing: gh (GitHub CLI)" && exit 1)
	@command -v node >/dev/null || (echo "missing: node $$(cat .nvmrc) or later" && exit 1)
	@node scripts/check-toolchain.mjs

ci: install check test ## Everything CI runs
