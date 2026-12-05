#!/bin/sh
# usage: run-all.sh <mode> [kind,...]  Runs the matrix in the three engines, one after the other.
cd "$(dirname "$0")" || exit 1
for engine in chrome firefox webkit; do node run-matrix.mjs "$engine" "$1" $2; done
