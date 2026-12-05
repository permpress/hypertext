# E10 clean getters (throwaway, never merged)

Walkers in `src/walkers.mjs`, the attack corpus in `src/corpus.mjs`, drivers in `src/engines.mjs`.
Run from this folder, one browser at a time:

    node run-matrix.mjs chrome          # then firefox, webkit; writes out/matrix-*.json and out/truth.json
    node run-extra.mjs polyfills|policies|effects|style|perf chrome
    node analyse.mjs chrome detail
    ./run-all-extra.sh

Chrome's tree comes from CDP `DOM.getDocument` with pierce, which runs no page code. Firefox and WebKit are compared with Chrome's tree for the same page. `out/` is git-ignored.
