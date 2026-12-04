#!/bin/bash
# One huge case at a time. Appends a JSON line per case to $OUT/big.jsonl: the case's RESULT plus Node's peak RSS from time -l.
cd "$(dirname "$0")"
OUT=/private/tmp/claude-501/e8/results
mkdir -p $OUT
run() {
  local label="$*"
  echo "== $label $(date +%T) load $(uptime | sed 's/.*averages: //')" >&2
  local log=$(mktemp /private/tmp/claude-501/e8/runlog.XXXXXX)
  perl -e "alarm ${ALARM:-600}; exec @ARGV" /usr/bin/time -l node --max-old-space-size=4096 src/big.mjs "$@" > $log 2>&1
  local code=$?
  local peak=$(grep "maximum resident" $log | awk '{print $1}')
  local result=$(grep '^RESULT ' $log | sed 's/^RESULT //')
  if [ -z "$result" ]; then result="{\"design\":\"$1\",\"method\":\"$2\",\"sizeMiB\":$3,\"shape\":\"$4\",\"ok\":false,\"error\":\"no result line, exit $code: $(tail -c 300 $log | tr '\n"' '  ')\"}"; fi
  echo "{\"args\":\"$label\",\"exit\":$code,\"nodePeakRssBytes\":${peak:-0},\"result\":$result}" >> $OUT/big.jsonl
  rm -f $log
  sleep 3
}
for spec in "$@"; do run $spec; done
