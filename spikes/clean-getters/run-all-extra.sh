#!/bin/sh
# Sequential, one browser at a time. Chrome first, so that its truths exist for the other engines.
perl -e 'alarm 600; exec @ARGV' node run-extra.mjs polyfills chrome > out/extra-polyfills-chrome.log 2>&1
for e in firefox webkit; do
  perl -e 'alarm 1200; exec @ARGV' node run-matrix.mjs $e > out/$e.log 2>&1
  for k in polyfills policies; do perl -e 'alarm 400; exec @ARGV' node run-extra.mjs $k $e > out/extra-$k-$e.log 2>&1; done
  perl -e 'alarm 300; exec @ARGV' node run-extra.mjs perf $e > out/extra-perf-$e.log 2>&1
done
echo finished > out/all-extra.done
