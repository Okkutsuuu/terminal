#!/bin/sh
# Spike `notify` program for Codex. Codex runs it with the notification JSON
# appended as the last argument (it is not sent on stdin).
#
# Env: OKKUTSU_EVENT_LOG (required), OKKUTSU_SESSION_ID (checked for inheritance)

log="${OKKUTSU_EVENT_LOG:?OKKUTSU_EVENT_LOG is not set}"
for last; do :; done
payload=$(printf '%s' "${last:-null}" | tr '\n' ' ')
printf '{"t":%s,"agent":"codex","label":"notify","okkutsu_session_id":"%s","argc":%s,"payload":%s}\n' \
  "$(date +%s)" "${OKKUTSU_SESSION_ID:-}" "$#" "$payload" >> "$log"
exit 0
