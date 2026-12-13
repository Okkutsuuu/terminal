#!/bin/zsh
# Runs the app's self-test (TESTING.md) and says what passed. It drives the real app for about a
# minute; the window has to stay visible.
#
#   scripts/selftest.sh [name] [arguments for the app]
#
# Results go to results/<name>/ (default "run"). Arguments such as --test-crash, --test-sites,
# --test-agents or --test-restore <folder> are passed on to the app.
set -euo pipefail
cd "${0:A:h}/.."

NAME=run
if (( $# > 0 )) && [[ $1 != --* ]]; then NAME=$1; shift; fi
OUT="$PWD/results/$NAME"
rm -rf "$OUT"
mkdir -p "$OUT"

ARGS=(--selftest --results "$OUT" --size 1440x900)
[[ -f build/test.mp4 ]] && ARGS+=(--test-media "$PWD/build/test.mp4")
open -W -n build/Okkutsu.app --args "${ARGS[@]}" "$@"
python3 scripts/selftest-summary.py "$OUT/results.json"
