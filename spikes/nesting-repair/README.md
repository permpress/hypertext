# E9: nesting repair (throwaway)

Throwaway code for experiment E9. This branch is never merged. Results are in `docs/research/capture-engine/nesting-repair.md` on `main`.

Run from this folder, in this order. Nothing is installed or downloaded: it uses `pnpm install --offline` at the repository root, the harness's Chrome driver and sinkhole, and Playwright's cached Firefox and WebKit. Output goes to the git-ignored `out/`.

```sh
node run-catalogue.mjs   # 416 trees: serialize, re-parse in Chrome (srcdoc, DOMParser, file, scripting off), Firefox and WebKit
node run-repair.mjs      # every repair strategy, looped until the re-parsed tree equals the repaired tree
node run-fidelity.mjs 0 4   # text, boxes and pixels against the live page; run shards 0 to 3
node analyse.mjs         # tables for the results page
node run-fuzz.mjs 1500   # random trees: survival in three engines, every strategy in Chrome
node run-holes.mjs       # hostile payloads at inexpressible nesting, four orderings, files loaded with no policy
node run-semantics.mjs   # what repairs change besides looks: links, forms, controls, ids, lost text
node run-cross.mjs       # repaired files read from disk in all three engines
```

- `src/page-lib.js` runs inside the page: canonical tree reader, serializer, builder, filter, repairs and the repair loop.
- `src/corpus.mjs` is the catalogue; `src/hostile.mjs` the hostile cases; `src/fuzz-gen.mjs` the seeded random trees.
- Repairs act on the DOM in place. The loop is: serialize, parse, find the first difference, repair the node there, again.
