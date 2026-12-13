#!/bin/sh
# Spike hook: append one agent event to a JSONL log.
#
# It prints nothing on stdout and always exits 0, so it never makes a
# decision for the agent (no allow / deny / block / continue).
#
# Usage: log-event.sh <agent> <label>     (event JSON arrives on stdin)
# Env:   OKKUTSU_EVENT_LOG   file to append to (required)
#        OKKUTSU_SESSION_ID  per-tab id set by the terminal (checked for inheritance)

log="${OKKUTSU_EVENT_LOG:?OKKUTSU_EVENT_LOG is not set}"

# JSON from the agent; newlines are only whitespace between tokens, so
# folding them keeps the JSON valid and the log one line per event.
payload=$(cat | tr '\n' ' ')
[ -n "$payload" ] || payload=null

# Can the hook reach a controlling terminal? (Claude Code docs say no.)
if ( : >/dev/tty ) 2>/dev/null; then tty=true; else tty=false; fi

printf '{"t":%s,"agent":"%s","label":"%s","okkutsu_session_id":"%s","has_tty":%s,"payload":%s}\n' \
  "$(date +%s)" "$1" "$2" "${OKKUTSU_SESSION_ID:-}" "$tty" "$payload" >> "$log"
exit 0
