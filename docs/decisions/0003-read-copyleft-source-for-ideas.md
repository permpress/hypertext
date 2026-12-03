# 0003. Read copyleft source for ideas, and copy none of it

- **Status:** Accepted (owner, 2026-12-03)
- **Date:** 2026-12-03
- **Plan:** [packmein v1](../plans/packmein-v1.md)

## Context

SingleFile and several web-archiving tools solve problems packmein faces, under AGPL (GNU Affero General Public License) or GPL terms. An earlier agent rule forbade reading the source of `single-file-core`.

## Decision

The owner's words: "we can also borrow ideas from their code (but not copy) for places where licenses are not permissive". Our reading (the owner may correct it): reading such source is allowed; copying, porting or depending on it is not.

## Consequences

- Code written after reading copyleft source is easier to challenge as derived from it. packmein cannot claim it was built without seeing that source.
- Proposed safeguards, not legal advice: readers write plain-language notes without code or internal names; implementers work from notes and web standards; each borrowed idea records its origin.
- This replaces the earlier ban on reading `single-file-core`. The MIT license and the ban on copying stay.

## Alternatives considered

- Learn only from documentation and issue trackers: a stronger independence claim, with fewer ideas.
