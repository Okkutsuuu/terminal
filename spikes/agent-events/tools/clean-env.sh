#!/bin/sh
# Run a command without the parent Claude Code session's CLAUDE*/CLAUDECODE
# variables, so a nested `claude` starts as if launched from a plain terminal.
for v in $(env | sed -n 's/^\(CLAUDE[A-Za-z0-9_]*\)=.*/\1/p'); do unset "$v"; done
exec "$@"
