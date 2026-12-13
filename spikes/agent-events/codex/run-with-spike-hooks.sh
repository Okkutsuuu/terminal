#!/bin/sh
# Run Codex with the spike's hooks and notify program, passed per invocation
# with -c overrides. Nothing is written to ~/.codex.
#
# Usage: codex/run-with-spike-hooks.sh <codex args...>
# Env:   OKKUTSU_EVENT_LOG (required by the hook), OKKUTSU_SESSION_ID (optional)

here=$(cd "$(dirname "$0")/.." && pwd)
export OKKUTSU_HOOK="$here/hooks/log-event.sh"

# One inline-TOML matcher group per event. $OKKUTSU_HOOK stays literal here and
# is expanded by the shell Codex uses to run the hook.
h() { printf 'hooks.%s=[{hooks=[{type="command",command="\\"$OKKUTSU_HOOK\\" codex %s",timeout=3}]}]' "$1" "$1"; }

exec "${CODEX_BIN:-codex}" \
  -c "notify=[\"$here/codex/notify-log.sh\"]" \
  -c "$(h SessionStart)" -c "$(h UserPromptSubmit)" -c "$(h PreToolUse)" \
  -c "$(h PermissionRequest)" -c "$(h PostToolUse)" -c "$(h Stop)" \
  -c "$(h Interrupt)" -c "$(h SessionEnd)" -c "$(h SubagentStop)" \
  "$@"
