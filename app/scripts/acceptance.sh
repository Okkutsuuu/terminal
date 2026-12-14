#!/bin/zsh
# The acceptance run of v0.2 (TESTING.md A-7): the real app with the real agents signed in on
# this Mac, Grok Build in Unified Mode and Claude Code in Native Mode, on a small real task in a
# throwaway git repository made here.
#
# Unlike the self-test, this sends real messages to those two agents, so it uses a little of
# your plans with them, and it answers their questions about the two files of that repository
# as you would (D-044). It sends nothing if an agent is signed out or would be billed as API
# usage. It takes five to fifteen minutes; keep the window visible and leave the keyboard alone.
#
#   scripts/acceptance.sh
#
# Results go to results/accept/ (results.json and pictures). The repository is left where it
# was made, so it can be looked at afterwards; its path is printed at the end.
#
#   scripts/acceptance.sh run
#
# is the acceptance run of v0.3 instead (TESTING.md A-9): a run of two tasks in the same kind
# of repository. Claude Code builds in a working copy of its own, Okkutsu runs the tests, Grok
# Build reviews, and the work is staged in the repository's folder. The same rules hold: real
# messages, a little of your plans, answers only about the files of that working copy. Results
# go to results/accept-run/. Working copies are made beside the repository, not in here.
set -euo pipefail
cd "${0:A:h}/.."

OUT="$PWD/results/accept"
FLAG=--test-acceptance
if [[ "${1:-}" == run ]]; then
  OUT="$PWD/results/accept-run"
  FLAG=--test-acceptance-run
fi
rm -rf "$OUT"
mkdir -p "$OUT"

# A path with no link in it: the agents name files by the folder's real path.
BASE=$(cd "$(mktemp -d)" && pwd -P)
REPO="$BASE/okk-acceptance"
mkdir "$REPO"
cat > "$REPO/calc.js" <<'JS'
// A very small calculator.
function add(a, b) {
  return a + b;
}

module.exports = { add };
JS
cat > "$REPO/test.js" <<'JS'
const assert = require('node:assert');
const calc = require('./calc.js');

assert.strictEqual(calc.add(2, 3), 5);

console.log('all tests passed');
JS
cat > "$REPO/README.md" <<'MD'
# okk-acceptance

A very small calculator, for trying coding agents on. `node test.js` runs its tests.
MD
git -C "$REPO" init -q -b main
git -C "$REPO" add -A
git -C "$REPO" -c user.name='Okkutsu acceptance run' -c user.email='okkutsu-acceptance' -c commit.gpgsign=false commit -q -m 'A very small calculator'

open -W -n build/Okkutsu.app --args --selftest --results "$OUT" --size 1440x900 "$FLAG" "$REPO"
STATUS=0
python3 scripts/selftest-summary.py "$OUT/results.json" || STATUS=$?
echo "The repository of this run: $REPO"
exit $STATUS
