# 0003. Read copyleft source for ideas, and copy none of it

- **Status:** Accepted (owner, 2026-12-03)
- **Date:** 2026-12-03
- **Plan:** [packmein v1](../plans/packmein-v1.md)

## Context

SingleFile and several web-archiving tools solve problems packmein faces, under AGPL (GNU Affero General Public License) or GPL (GNU General Public License) terms. A 2026-12-03 agent rule forbade reading the source of `single-file-core`.

## Decision

The owner's words: "we can also borrow ideas from their code (but not copy) for places where licenses are not permissive". Our reading (the owner may correct it): for copyleft projects, reading source is allowed; copying, porting or depending on it is not.

## Consequences

- Code written after reading copyleft source is easier to challenge as derived from it. packmein cannot claim it was built without seeing that source.
- Proposed safeguards, not yet approved and not legal advice: readers write plain-language notes without code or internal names. Whoever reads a project's source does not write the matching code. Implementers do not open that repository. Each borrowed idea records its origin.
- The owner deferred legal questions on 2026-12-03.
- This replaces the earlier ban on reading `single-file-core`. The MIT license and the ban on copying stay.

## Alternatives considered

- Learn only from documentation and issue trackers: a stronger independence claim, with fewer ideas.
