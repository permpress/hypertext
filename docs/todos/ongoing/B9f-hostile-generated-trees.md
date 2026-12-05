# B9f: Run seeded random trees through serializer, packer and verifier

| Field | Value |
|---|---|
| ID | `B9f` |
| Status | `ongoing` |
| Plan | [packmein v1](../../plans/packmein-v1.md), sections 5.2, 5.7 and 9.2 (row 9) |
| Depends on | B9e |
| ADRs | [0005](../../decisions/0005-verify-saved-files-in-a-browser.md) |
| Branch | `test/b9f-hostile-generated-trees` |
| PR title | `test(harness): run seeded random trees through the packer and a browser verifier` |
| Size | M (planned 250 to 350 lines) |
| PR | — |

## Goal

Show, over many generated trees, what E2 showed for 10,000: nothing released is active, and what the verifier rejects is written nowhere.

## Context

- [E2 result](../../research/capture-engine/hostile-round-trip.md), "Generated trees found no active content": seeds 1 to 10,000, even seeds with a mild vocabulary and odd seeds with a chaotic one. The `DOMParser` verifier gave the same verdict as a file load on all of them and released 7,884 of 10,000. The first version of the serializer, on seeds 1 to 2,000, ran no code but made 3 requests.
- The spike's generator is `spikes/hostile-round-trip/src/fuzz.js` on branch `spike/e2-hostile-round-trip` (commit `e3bd190`). It built trees in an inert document; this todo builds records instead.
- [B9e](../done/B9e-hostile-cases.md): the builder, the pipeline and the referee.

## Scope

**In scope:** a seeded generator of record streams; a run over a default number of seeds; a way to run 10,000; the comparison of verdict and file load on a sample.

**Out of scope:** generated stylesheets (E2's 4,000 random sheets; they come with the CSS rewriting), random markup strings (the `parse5` comparison is not needed: no `parse5` verifier exists), real pages.

## Target files

| File | Change |
|---|---|
| `packages/harness/test/hostile-generate.ts` | (new) `generateItems(seed: number): CaptureItem[]`, a small seeded PRNG (mulberry32), the two vocabularies |
| `packages/harness/test/hostile-fuzz.test.ts` | (new) |
| `docs/agents/commands.md` | the `HOSTILE_SEEDS` variable |

## How it works

- `generateItems(seed)`: an even seed uses a mild vocabulary (ordinary HTML elements and attributes, short text), an odd seed a chaotic one (every element and attribute name E2 lists as dangerous, `select`, `template`, nested `iframe` frames, entity-looking text, `</tag>` text, odd Unicode). At most 60 elements per tree and 3 frames. The same seed always gives the same stream.
- The run takes seeds `1..N`, with `N = Number(process.env.HOSTILE_SEEDS ?? 300)`. For each: `pack` with the Chrome verifier of B9e; the verdict is released or rejected.
- For every seed, the invariants, checked on the parsed tree that the verifier read (not on the byte string, where escaped text may contain `<script` or ` onclick=`): no `script` or `style` element, no attribute starting `on`, no `href` outside the allowed schemes; and nothing is written to the sink on a rejection.
- For the first 10 released seeds of each parity and for every released seed that contains a frame or a shadow root, up to 40 files in all, the bytes are opened with `checkOffline` and must return `[]`. This keeps the run within a few minutes; `HOSTILE_LOADS` raises the number.
- E2's "released, but the file load differs" comparison is not repeated here: the verifier's tree is already the file's parse, and `checkOffline` covers behaviour. State that in the Implementation Record.
- Two counters printed at the end: released and rejected. E2's released ratio (about 79%) is an informational comparison, not an assertion; the new serializer drops more, so it will differ.

## Steps

- [ ] Write the PRNG and the generator; test that two calls with one seed are equal and that seeds 1 and 2 differ.
- [ ] Write the run and invariants.
- [ ] Time 300 seeds on a laptop and set the defaults so the file adds at most three minutes to `make test`.
- [ ] Run 10,000 seeds once by hand (`HOSTILE_SEEDS=10000`) and put the counts, the Chrome version and the time in the Implementation Record.

## Edge cases (must be covered)

| Input | Expected |
|---|---|
| Seed 1 run twice | Same bytes or the same rejection |
| A generated tree with an `iframe` at depth 3 | Released; nested trees match |
| A generated tree with nesting HTML cannot express | Rejected, nothing written (until B9g; then trees outside its three classes, and any it cannot settle) |
| A tree whose strings contain the token prefix | Prefix changes; released |
| `HOSTILE_SEEDS=0` | Test fails with a message (no silent pass) |
| Any seed whose released file makes a request or runs code | The test fails, printing the seed so it can be replayed |

## Acceptance criteria

300 seeds pass in Chrome with the file-load sample clean; the 10,000-seed run done once by hand has zero safety violations or the failing seeds are in the Implementation Record and fixed.

## Tests

This todo is tests; at least the five cases above plus the seed run itself.

## Verification

```sh
HOSTILE_SEEDS=300 node --test packages/harness/test/hostile-fuzz.test.ts
make ci
```

## Docs to update

`docs/agents/commands.md`, and the plan's section 9.2.

## Risks and open questions

- **Random tests cannot prove absence.** E2 says so; so does this todo. The number of seeds is a cost choice, not a proof.
- **Time.** E2's full run took about 24 minutes with several tests per seed. The defaults here are a proposal to calibrate.
- **Generated frames and shadow roots** exercise `serializeFrame` more than the hand cases do, and may expose serializer bugs. A bug found here is fixed in a separate change with its own test.
- **Generated nesting is repaired for three classes later (D21).** The line "A generated tree with nesting HTML cannot express: Rejected" holds until [B9g](../done/B9g-nesting-repair.md) lands. Then trees whose only defects are in the three accepted classes settle and are `released` with a loss, and every other tree stays `rejected`. B9g changes the expectation in its own pull request if this todo is done by then; if B9g lands first, write the post-B9g expectation from the start. E9's generator settled all 1,159 defective trees, but used the drop fallback on four in five; B9g has no drop fallback, so expect many generated trees to be refused (see the [E9 results](../../research/capture-engine/nesting-repair.md)).

## Definition of done

- [ ] Claimed: first commit moved this file `ready/` -> `ongoing/`
- [ ] Follows the applicable guidelines
- [ ] Both `/code-review` rounds run per `AGENTS.md`; findings and fixes in commit messages
- [ ] `/write-readable-code` run if code changed; findings fixed or explained, listed in commit messages
- [ ] Prose drafted with `/writing` and reviewed with `/writing-review`
- [ ] `make check` and `make test` green
- [ ] Moved `ongoing/` -> `done/` in the last work commit; plan updated; Implementation Record added
