# Browserless verification spike (throwaway, never merged)

A narrow output form (`src/form.mjs`), a writer, a checker, an insertion step, and the runs that attack them.

```sh
npm ci            # playwright-core 1.65.2 only; Firefox and WebKit come from the local Playwright cache
node run-accept.mjs      # correct cases through writer, checker, insertion, three browsers
node run-attacks.mjs     # hand-built attacks, as input and as positive controls
node run-fuzz.mjs        # generated pages, mutations, markup soup; accepted files loaded in browsers
node run-insertion.mjs   # the byte-insertion step
node run-memory.mjs      # peak memory per step and shape
```

Chrome runs through the repository's harness driver and sinkhole (`packages/harness/src`).
