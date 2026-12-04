# E8: skeleton verification (throwaway)

Spike for experiment E8. Never merged. Results page: `docs/research/capture-engine/skeleton-verification.md`.

Run (Node 24, Chrome installed, Playwright's cached Firefox and WebKit; nothing is downloaded):

```sh
npm install                      # playwright-core 1.65.2 only
node run-checks.mjs              # base64 chunking and replacement against an independent encoding
node run-attacks.mjs             # 121 hand-built attacks, three engines
node run-css.mjs                 # tokens inside CSS url() contexts (a preview of row 11)
N_MODELS=20000 N_MUT=60000 LOAD_CHROME=3000 LOAD_OTHER=400 CALIBRATE=3000 node run-fuzz.mjs
./run-big.sh "A none 200 single" "B fetch 200 single"   # one huge case per process; see src/big.mjs
```

Output goes to `/private/tmp/claude-501/e8/` (override with `E8_OUT`); nothing is committed.
`src/serialize.mjs` (B9a/B9b rules), `src/pack.mjs` (B9c), `src/verify.mjs` (B9d) are written from the todos.
