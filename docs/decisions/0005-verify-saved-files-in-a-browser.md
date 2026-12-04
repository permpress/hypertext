# 0005. Verify saved files in a browser, and ship browserless capture only after its checker passes

- **Status:** Accepted (owner, 2026-12-03)
- **Date:** 2026-12-03
- **Plan:** [packmein v1](../plans/packmein-v1.md), sections 5.2 and 9.3

## Context

A saved file must not run code or load anything remote. The approved design verified output with `parse5` outside browsers. In [E2](../research/capture-engine/hostile-round-trip.md), files passed `parse5` checks and still ran code or made requests in Chrome 158. In [E4](../research/capture-engine/large-page-memory.md), removing base64 before parsing let live handlers through.

## Decision

The owner's words, accepting our recommendations: "recommendations are good". Our reading (the owner may correct it):

- Where a browser is available, including a driven Chrome, its parser verifies the output.
- Without a browser, packmein accepts only a narrow output form that it writes itself, with its own checker.
- That path ships only after experiment [E7](../todos/done/E7-browserless-verification.md) passes; it passed its tests on 2026-12-04, with the limits in its [results](../research/capture-engine/browserless-verification.md).

## Consequences

- The first release, driving Chrome from the command line, does not wait for a browserless checker.
- Without a browser, capture, packing and upload checks wait for E7, and may not come.
- Verification of very large output inside a browser still has to be shown.

## Alternatives considered

- Rely on `parse5`, alone or with the extra checks tried in E2: reproduced inputs defeated both.
- Drop browserless capture now. Our assessment, not a choice the owner was offered: wait for E7.
