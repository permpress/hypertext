# E11 spike: where should the walker read a page's CSS from?

Throwaway code. Never merged. Results page: `docs/research/capture-engine/css-source.md` on the docs branch.

```sh
node run.mjs chrome        # also firefox, webkit; an id prefix as second argument runs fewer cases
node perf.mjs chrome       # cost on a 1 MiB sheet, 2,000 rules and one 1 MiB rule
node analyse.mjs           # tables from out/results-*.json
./run-all.sh               # all of it, one engine after the other
```

- `src/corpus.mjs`: the 50 pages; `src/site.mjs` answers every address from memory.
- `src/reader.mjs`: the in-page reader (saved getters, indexed loops).
- `src/candidates.mjs`: the five candidates (S, SB, R, RB, H) and C, and the scores.
- `src/engines.mjs`: Chrome through the harness driver, Firefox and WebKit through Playwright, all behind the sinkhole.
