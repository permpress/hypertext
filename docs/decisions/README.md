# Decisions (ADRs)

One file per hard-to-reverse decision. Agents must not assume a decision that is not recorded here.

- **Name:** `NNNN-kebab-title.md`, numbered in order of creation. Numbers are never reused.
- **Title** states the decision, with the reason when short.
- **Status:** `Proposed`, `Accepted (owner, YYYY-MM-DD)`, or `Superseded by NNNN`. A provisional record names the todo whose check can change it.
- **Never rewrite an accepted record.** Add a dated `Amended` bullet under the header for a small change, or write a new record and mark the old one superseded.
- Copy [TEMPLATE.md](TEMPLATE.md). Add a row below in the same PR.

| ADR | Decision | Status | Plan |
|---|---|---|---|
| [0001](0001-record-decisions-as-adrs.md) | Record decisions as ADRs | Accepted | n/a |
| [0002](0002-mit-clean-implementation.md) | License under MIT and implement page capture from scratch | Accepted (owner, 2026-12-03) | n/a |
| [0003](0003-read-copyleft-source-for-ideas.md) | Read copyleft source for ideas, and copy none of it | Accepted (owner, 2026-12-03) | [v1](../plans/packmein-v1.md) |
| [0004](0004-split-packages-under-packmein-scope.md) | Publish split packages under the @packmein scope | Accepted (owner, 2026-12-03) | [v1](../plans/packmein-v1.md) |
| [0005](0005-verify-saved-files-in-a-browser.md) | Verify saved files in a browser, and ship browserless capture only after its checker passes | Accepted (owner, 2026-12-03) | [v1](../plans/packmein-v1.md) |
