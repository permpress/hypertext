#!/bin/sh
# Runs every design one after another (one Chrome at a time).
cd "$(dirname "$0")"
export OUT=${OUT:-/private/tmp/claude-501/c8a/out}
for d in N F P P-nopref P2 PF P-bad P-filter; do
  uptime
  node run.mjs $d > $OUT/$d.log 2>&1
  echo "done $d exit=$?"
done
for d in N F P PF P2; do
  node run.mjs $d --forms > $OUT/$d-forms.log 2>&1
  echo "done $d forms exit=$?"
done
