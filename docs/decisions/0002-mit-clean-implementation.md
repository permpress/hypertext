# 0002. License under MIT and implement page capture from scratch

- **Status:** Accepted (owner, 2026-12-03)
- **Date:** 2026-12-03
- **Plan:** n/a
- **Amended (2026-12-03):** the owner renamed the project from hypertext to packmein. Read "hypertext" below as packmein.
- **Amended (2026-12-03):** reading copyleft source for ideas is now allowed; see [0003](0003-read-copyleft-source-for-ideas.md). The ban on copying stays.

## Context

hypertext needs to do what [SingleFile](https://github.com/gildas-lormeau/SingleFile) does: save a rendered page into one HTML file. SingleFile and `single-file-core` are licensed AGPL-3.0 (as of December 2026), so building on them would carry that license into hypertext.

## Decision

hypertext is MIT licensed, with copyright held by permpress. The capture functionality is rebuilt from web standards and browser documentation. The owner's words: "it'll be MIT licensed, so we won't use single-file-core but we'll rebuild that functionality."

## Consequences

- No code is copied or ported from SingleFile or any AGPL or GPL project, and none is added as a dependency.
- Expect lower fidelity than SingleFile until real pages have been tested and fixed. This is an opinion, not a measurement.
- SingleFile may be run separately to compare output.

## Alternatives considered

- Wrap `single-file-core`: less work and mature behavior, but the AGPL applies.
