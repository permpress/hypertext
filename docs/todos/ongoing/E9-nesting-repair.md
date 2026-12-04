# E9: Find out whether repairing nesting that HTML cannot express is safe and worth it

| Field | Value |
|---|---|
| ID | `E9` |
| Status | `ongoing` |
| Plan | [packmein v1](../../plans/packmein-v1.md), sections 5.7 and 9.1, decision D16 |
| Depends on | None |
| ADRs | None |
| Branch | `docs/e9-nesting-repair` |
| PR title | `docs(research): record E9 nesting repair results` |
| Size | M |
| PR | — |

## Goal

Answer one question: where a live page holds nesting that HTML cannot express, can the packer repair the node, report a loss, and verify again, without opening a new hole?

## Steps

- [ ] Catalogue the trees that do not survive serialize and re-parse, in Chrome, Firefox and WebKit.
- [ ] Try each candidate repair on them and measure exact-tree match and visual fidelity.
- [ ] Look for holes a repair could open.
- [ ] Write the recommendation, and update the results page, the plan and the todos it touches.
