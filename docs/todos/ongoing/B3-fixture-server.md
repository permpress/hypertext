# B3: Serve test pages from two origins and describe what each should keep

| Field | Value |
|---|---|
| ID | `B3` |
| Status | `ongoing` |
| Plan | [packmein v1](../../plans/packmein-v1.md), sections 7 and 9.2 |
| Depends on | B1 |
| ADRs | [0002](../../decisions/0002-mit-clean-implementation.md), [0004](../../decisions/0004-split-packages-under-packmein-scope.md) |
| Branch | `test/b3-fixture-server` |
| PR title | `test(harness): add a two-origin fixture server and first fixtures` |
| Size | M |
| PR | — |

## Goal

Create the private harness package with a local server on two origins and the first fixtures with declared expectations.

## Context

- [Plan](../../plans/packmein-v1.md), section 7.2: each fixture states, for each route, the content or the loss expected.
- [Byte retrieval](../../research/capture-engine/byte-retrieval.md): cross-origin and frame cases worth serving.

## Scope

**In scope:** server, fixture manifest format, and fixtures for text, a stylesheet, an image, a font, a nested cross-origin frame and a shadow tree.

**Out of scope:** opening saved files (B4) and fidelity measures (B5).

## Target files

| File | Change |
|---|---|
| `packages/harness/package.json, tsconfig.json` | (new) private, never published |
| `packages/harness/src/server.ts` | (new) `startFixtureServer(): Promise<{ origins: [string, string]; close(): Promise<void> }>` |
| `packages/harness/src/manifest.ts` | (new) fixture manifest type and loader |
| `packages/harness/fixtures/<name>/` | (new) pages and `fixture.json` |
| `packages/harness/test/server.test.ts, manifest.test.ts` | (new) |

## Steps

- [ ] Listen on loopback only, on two free ports, using `127.0.0.1` and `localhost` as separate origins.
- [ ] Replace `{{ORIGIN_A}}` and `{{ORIGIN_B}}` in text responses, because ports are random.
- [ ] Create every image and font in the repository or by code; store no third-party page or asset.
- [ ] Define the manifest: entry path, expected visible text, expected resources, and expected losses per route.

## Edge cases (must be covered)

| Input | Expected |
|---|---|
| A path that climbs out of the fixture folder, plain or encoded | 404, nothing outside is read |
| An unknown fixture or file | 404 |
| A manifest with a missing or unknown field | Loading fails, naming the fixture |
| Two test runs at once | Both get their own ports |

## Acceptance criteria

Both origins serve every fixture, and every manifest loads.

## Tests

`node:test`, offline; one case per edge case.

## Verification

```sh
make ci
```

## Docs to update

`docs/agents/commands.md`, `docs/agents/layout.md` and `AGENTS.md` where commands or folders change.

## Risks and open questions

None.

## Definition of done

- [x] Claimed: first commit moved this file `ready/` -> `ongoing/`
- [ ] Follows the applicable guidelines
- [ ] `/code-review` run per `AGENTS.md`; findings and fixes in commit messages
- [ ] `/writing-review` run on any prose
- [ ] `make check` and `make test` green
- [ ] Moved `ongoing/` -> `done/` in the last work commit; plan updated; Implementation Record added
