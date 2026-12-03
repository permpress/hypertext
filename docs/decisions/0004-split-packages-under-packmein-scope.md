# 0004. Publish split packages under the @packmein scope

- **Status:** Accepted (owner, 2026-12-03)
- **Date:** 2026-12-03
- **Plan:** [packmein v1](../plans/packmein-v1.md)

## Context

The engine runs in web pages, Node, Bun and Workers, and each needs different code and dependencies. The research recommended one package with several entry points.

## Decision

The owner's words: "the packages will be @packmein namespaced, so we'll split them up appropriately". Our reading (the owner may correct it): every published package is named `@packmein/...`, split where runtime or dependencies differ. The package list lives in the plan and may change before first publication.

## Consequences

- A web page installs no server code, and `parse5` stays out of the core.
- Each package needs its own first publish and trusted publisher setup.
- Proposed: all packages share one version number, to avoid mismatched combinations.

## Alternatives considered

- One package with several entry points: one release setup, but one shared dependency list.
