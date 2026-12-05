#!/bin/sh
# Runs the whole matrix, one engine after the other, then the cost runs.
cd "$(dirname "$0")"
mkdir -p out
for e in chrome firefox webkit; do node run.mjs $e > out/$e.log 2>&1; done
for e in chrome firefox webkit; do node perf.mjs $e > out/perf-$e.log 2>&1; done
