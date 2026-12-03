# B3: Serve test pages from two origins and describe what each should keep

| Field | Value |
|---|---|
| ID | `B3` |
| Status | `done` |
| Plan | [packmein v1](../../plans/packmein-v1.md), sections 7 and 9.2 |
| Depends on | B1 |
| ADRs | [0002](../../decisions/0002-mit-clean-implementation.md), [0004](../../decisions/0004-split-packages-under-packmein-scope.md) |
| Branch | `test/b3-fixture-server` |
| PR title | `test(harness): add a two-origin fixture server and first fixtures` |
| Size | L (planned as M; not split) |
| PR | [#12](https://github.com/permpress/packmein/pull/12) |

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

- [x] Listen on loopback only, on two free ports, using `127.0.0.1` and `localhost` as separate origins.
- [x] Replace `{{ORIGIN_A}}` and `{{ORIGIN_B}}` in text responses, because ports are random.
- [x] Create every image and font in the repository or by code; store no third-party page or asset.
- [x] Define the manifest: entry path, expected visible text, expected resources, and expected losses per route.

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
- [ ] Follows the applicable guidelines (not met: size, see the Implementation Record)
- [x] `/code-review` run per `AGENTS.md`; findings and fixes in commit messages
- [x] `/writing-review` run on any prose
- [x] `make check` and `make test` green
- [x] Moved `ongoing/` -> `done/` in the last work commit; plan updated; Implementation Record added

## Implementation Record (2026-12-03)

- **Built:** the private `@packmein/harness` package: `startFixtureServer`, the manifest loader, and the `text`, `stylesheet`, `image`, `font`, `frames` and `shadow` fixtures.
- **Server:** it indexes the fixture files when it starts and answers only for those paths. The `localhost` origin listens on both loopback addresses, because a client may resolve the name to either.
- **Manifest:** `entry`, plus `text`, `resources` and `losses` for each of three routes: `page`, `chrome` and `static`. These follow the columns of the plan's options table, section 5.3.
- **Assets:** code in `src/assets.ts` draws both images and the font.
- **Deviations:** `startFixtureServer` takes an optional fixtures folder, so tests can use a temporary one. Added `src/index.ts`, `src/assets.ts`, `test/assets.test.ts` and a `*.ttf` line in `.gitattributes`. The change also adds `test/text.test.ts`, `src/files.ts` and `tsconfig.test.json`. Manifests also fail for a non-HTML entry, an unserved resource or a repeated list item. At roughly 1,500 changed lines it is far past size M and the git workflow's limit of about 400: the font drawn in code and the tests are much of it, and the todo was not split.
- **Seen in a browser:** headless Google Chrome 158 on macOS showed all six entry pages from the server. Screenshots showed the cross-origin font, both images, both nested frames, both shadow trees and the imported stylesheet.
- **Still open:** no packmein capture exists, so the expectations are untested predictions. The loss codes `frame-unreadable` and `resource-unreadable` are proposals until the report types name losses. The retry for a taken `::1` port and the path without IPv6 have no test. Visibility under CSS, text order across frame files and slot order wait for a browser check; the `shadow` fixture is left out of the order check.
- **Reviews:** two direct reviewers (standards, and the task with a writing check), then `/code-review high` on the pull request, then a lighter second review, which found three small faults, now fixed. Findings are fixed or recorded here and in commit messages. `main` was merged into the branch, not rebased, to avoid a force-push; the squash merge removes that commit.
