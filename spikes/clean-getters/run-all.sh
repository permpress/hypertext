#!/bin/sh
# One browser at a time. Chrome first, so that its truths exist for the other engines.
perl -e 'alarm 1500; exec @ARGV' node run-matrix.mjs chrome > out/chrome.log 2>&1
perl -e 'alarm 600; exec @ARGV' node run-extra.mjs polyfills chrome > out/extra-polyfills-chrome.log 2>&1
for e in firefox webkit; do
  perl -e 'alarm 1500; exec @ARGV' node run-matrix.mjs $e > out/$e.log 2>&1
  perl -e 'alarm 400; exec @ARGV' node run-extra.mjs polyfills $e > out/extra-polyfills-$e.log 2>&1
done
echo finished > out/all.done
