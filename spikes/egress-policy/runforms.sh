#!/bin/sh
cd "$(dirname "$0")"
export OUT=${OUT:-/private/tmp/claude-501/c8a/out}
for d in N F P PF P2; do
  node run.mjs $d --forms > $OUT/$d-forms.log 2>&1
  echo "done $d forms exit=$?"
done
