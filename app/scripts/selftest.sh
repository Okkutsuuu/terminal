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

# test-media/clip.mp4 is a six-second synthetic test pattern with a tone (TESTING.md says how it
# was made), so the media checks depend on no website.
# Tests/fixtures/fake-acp-agent.mjs is a stand-in coding agent, so Unified Mode is checked with
# no vendor's agent, account or network. It is run with the node on your PATH.
ARGS=(--selftest --results "$OUT" --size 1440x900 --test-media "$PWD/test-media/clip.mp4" --test-fake-agent "$PWD/Tests/fixtures/fake-acp-agent.mjs")
NODE=$(command -v node || true)
if [[ -n $NODE ]]; then ARGS+=(--test-node "$NODE"); fi
open -W -n build/Okkutsu.app --args "${ARGS[@]}" "$@"
python3 scripts/selftest-summary.py "$OUT/results.json"
