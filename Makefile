# One task entry point. CI runs exactly these targets, so "green locally" means "green in CI".
# Swap the stubbed targets for your stack's commands (pnpm, cargo, uv, ...) when you start a project.

.PHONY: help check check-docs check-code fmt test todos doctor ci

help: ## List targets
	@grep -E '^[a-z-]+:.*##' $(MAKEFILE_LIST) | awk -F':.*## ' '{printf "  make %-12s %s\n", $$1, $$2}'

check: check-docs check-code ## Everything CI runs on a pull request

check-docs: ## Todo board, doc index, and fact-check log checks (no network, no build)
	node scripts/check-todos.mjs
	node scripts/check-doc-indexes.mjs
	node scripts/check-fact-log.mjs

check-code: ## STUB: typecheck + lint + duplication + dead-code for your stack
	@echo "check-code: not configured yet. Add your stack's gates here (see docs/guidelines/maintainability.md)."

fmt: ## STUB: format the code
	@echo "fmt: not configured yet."

test: ## Repo script tests; STUB for your stack's tests
	node --test scripts/test/*.test.mjs
	@echo "test: add your stack's tests here."

todos: ## Print the todo board (derived, never committed)
	node scripts/check-todos.mjs --board

doctor: ## Check that required tools are installed
	@command -v git >/dev/null || (echo "missing: git" && exit 1)
	@command -v gh  >/dev/null || (echo "missing: gh (GitHub CLI)" && exit 1)
	@command -v node >/dev/null || (echo "missing: node (needed by scripts/)" && exit 1)
	@echo "ok"

ci: check test ## The whole fast lane locally
