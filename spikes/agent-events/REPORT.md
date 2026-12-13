# Phase Zero: agent event mechanisms for Smart Focus

Date: 13 December 2026. Mac: macOS 27.2, Apple Silicon.
Tested: Claude Code 2.1.346, Codex CLI 0.177.1. OpenCode is not installed, so its section is docs only.

**Headline.** Both installed agents already report their state to the terminal through **OSC 7501,
the Program Status Protocol**: `idle`, `working`, `blocked` (with `kind=permission`), `done` and
`clear`. Okkutsu can read this in xterm.js with no agent configuration, no hooks and no flags.
Hooks remain useful for the session id (resume), the last message (previews), and where OSC 7501
is off (tmux, older versions).

The raw byte captures in `runs/*.raw` were re-checked independently after this report was written:
`ESC]7501;state=…` sequences are present for both agents (Claude: working, blocked, done, idle,
clear; Codex: working, blocked, done, idle, clear).

## Files in this spike

| Path | What it is |
| --- | --- |
| `hooks/log-event.sh` | Hook used for both agents. Appends stdin JSON and `$OKKUTSU_SESSION_ID` to `$OKKUTSU_EVENT_LOG`. Prints nothing and always exits 0, so it never decides anything. |
| `claude/settings.hooks.json` | Settings passed with `claude --settings`. Hooks 14 events through `"$OKKUTSU_HOOK" claude <Event>` and sets `preferredNotifChannel: terminal_bell`. |
| `scratch/.claude/settings.json` | Project-level hooks (SessionStart, Stop), used only for the merge test. |
| `codex/run-with-spike-hooks.sh` | Runs `codex` with `-c notify=[...]` plus inline `-c hooks.<Event>=[...]` for 9 events. |
| `codex/notify-log.sh` | Codex `notify` program. Codex passes the JSON as the last argv entry. |
| `tools/pty_capture.py` | A small fake terminal. Runs an agent in a real PTY, answers DA1, cursor-position, OSC 10/11 and (optionally) OSC 7501 queries, follows a scripted list of keystrokes, and logs every OSC, bare BEL and mode change. |
| `tools/clean-env.sh` | Removes every `CLAUDE*` variable so a nested `claude` starts as if from a plain terminal. |
| `help/*.txt` | Captured `--help` and `codex features list` output. |
| `runs/*` | Raw evidence: `*.hooks.jsonl` (hook and notify payloads), `*.jsonl` (PTY event log), `*.raw` (bytes). Home paths are replaced with `~` and the username in encoded paths with `USER`. Stream output with account metadata is kept out of git. |

Model calls used: Claude 3 (`-p` once and the TUI twice, all `--model haiku`; the `-p` run cost
$0.0024). Codex 2 (`exec` once and the TUI once, with `model_reasoning_effort="low"`). All other
captures stopped at startup with no prompt.

---

## 1. Verified on this Mac

Commands run from `spikes/agent-events/scratch` with `SPIKE=..`. Common environment:
`TERM=xterm-256color TERM_PROGRAM=OkkutsuSpike` plus `OKKUTSU_HOOK=$SPIKE/hooks/log-event.sh
OKKUTSU_EVENT_LOG=<file> OKKUTSU_SESSION_ID=<id>`.

### 1.1 Claude Code reports OSC 7501, but only after the terminal answers its query

```
python3 -I $SPIKE/tools/pty_capture.py --out $SPIKE/runs/claude-startup --answer-7501 --steps '[...]' \
  -- $SPIKE/tools/clean-env.sh claude --settings $SPIKE/claude/settings.hooks.json \
     --setting-sources project,local --strict-mcp-config --model haiku
```

At startup Claude sends `OSC 7501;?` followed by DA1 (`CSI c`). When the terminal replies
`ESC]7501;?BEL` before the DA1 answer, Claude starts reporting (`runs/claude-startup.jsonl`):

```
osc 0    "✳ Claude Code"
osc 7501 "?"                      -> reply ESC]7501;?BEL, then DA1 reply
osc 7501 "state=idle:app=claude-code"
osc 0    "Claude Code"            (the status glyph is dropped once 7501 is supported)
... SIGHUP / exit ...
osc 7501 "state=clear"   osc 0 ""
```

Without the reply (`runs/claude-startup-no7501.jsonl`), Claude sends only the `?` query and never a
state, and the title keeps its `✳` glyph.

A full turn in the TUI, with typed prompts and focus-out sent first (`runs/claude-tui.jsonl`,
`runs/claude-tui-manual.jsonl`; `msg` is base64):

```
state=working:app=claude-code
state=working:app=claude-code:msg=<"Creating directory okkutsu_probe_dir2">
state=blocked:app=claude-code:kind=permission:msg=<"approve Bash: mkdir okkutsu_probe_dir2">   (20 ms after working)
  -- Esc (deny) -->  state=idle:app=claude-code
state=working ... state=done:app=claude-code                                                  (second turn, "Reply with OK")
```

Claude uses BEL as the terminator. It also sets the title (OSC 0) to a generated session title.

### 1.2 Codex reports OSC 7501 without asking first

Codex never sends the `7501;?` query; it writes reports directly with ST as the terminator, which
spec revision 0.3 allows (`runs/codex-startup*.jsonl`, `runs/codex-tui.jsonl`):

```
startup in an untrusted folder: state=blocked:app=codex:kind=permission:id=startup/trust   (trust screen)
update prompt:                  state=blocked:app=codex:kind=question:id=startup/update
normal start:                   state=idle:app=codex
turn:                           state=working:app=codex
approval dialog:                state=blocked:app=codex:kind=permission
  -- Esc (deny) -->             state=working, then state=idle
second turn:                    state=working ... state=done:app=codex
exit:                           state=clear
```

The title (OSC 0) is `<braille spinner> <task title> | <folder>` while working, and blinks
`[ ! ] Action Required | <task> | <folder>` during approval.

### 1.3 Claude Code hooks via `--settings` (`-p` mode)

```
GIT_CEILING_DIRECTORIES=$SPIKE OKKUTSU_SESSION_ID=test123 ... $SPIKE/tools/clean-env.sh \
  claude -p --model haiku --max-budget-usd 0.10 --settings $SPIKE/claude/settings.hooks.json \
  --setting-sources project,local --strict-mcp-config --output-format stream-json --verbose --include-hook-events \
  "Run this exact shell command with the Bash tool and nothing else: mkdir okkutsu_probe_dir" < /dev/null
```

Hooks that fired (`runs/claude-p.hooks.jsonl`):

```
SessionStart      keys: cwd,hook_event_name,session_id,source(startup),transcript_path
SessionStart      (project-level hook from scratch/.claude/settings.json, also fired)
UserPromptSubmit  + permission_mode,prompt,prompt_id
PreToolUse        + context_window,effort,model,tool_input,tool_name,tool_use_id
PermissionRequest + permission_suggestions,tool_input{command,description},tool_name
Stop              + background_tasks,last_assistant_message,session_crons,stop_hook_active
Stop              (project-level, also fired)
SessionEnd        reason: "other"
```

- **Environment inheritance.** Every hook saw `OKKUTSU_SESSION_ID=test123`. Hooks have no
  controlling terminal, so they cannot write escape sequences to `/dev/tty`.
- **Merge, not replace.** Hooks from `--settings` merge with other settings levels; the
  project-level hooks fired too.
- **No answer from the hook.** In `-p` mode a PermissionRequest with no decision is auto-denied; the
  directory was not created.

### 1.4 Claude Code hooks in the interactive TUI

- With `--permission-mode manual`: `PermissionRequest` fired in the same second as `state=blocked`;
  `Notification{notification_type:"permission_prompt"}` about 6 s later (with BEL, because of
  `terminal_bell`); Esc fired `Interrupt{reason:"permission_denied"}` and no Stop.
- Without that flag this account's interactive default was `permission_mode:"auto"`: `mkdir` was
  auto-approved by Claude's own classifier, no dialog appeared, and the spike approved nothing.
- `Notification{notification_type:"idle_prompt"}` fired 60 s after Stop, with a BEL.
- **Duplicates.** In interactive mode `SessionStart` and `Stop` each fired twice with identical
  payloads and the same `prompt_id`. In `-p` mode each fired once.
- **SubagentStop false positives.** Fired after every turn from Claude's internal agents. Not useful.
- Two Ctrl-C presses fired `SessionEnd{reason:"prompt_input_exit"}`; SIGHUP fired `reason:"other"`.
- In an untrusted folder, hooks wait until the trust dialog is accepted (documented).

### 1.5 Claude terminal signals

- `preferredNotifChannel:"terminal_bell"` works when passed per invocation in `--settings`. BEL
  arrived at the `permission_prompt` (+6 s) and `idle_prompt` (+60 s) moments.
- Claude enables focus reporting (`?1004h`) and uses focus-out to decide the person is away.
- No OSC 9 or OSC 777 was seen; Claude sends those only for iTerm2, Ghostty or Kitty, or when that
  channel is set.

### 1.6 Codex `notify` per invocation

- `-c 'notify=["…/notify-log.sh"]'` works, and `codex exec` triggers it (JSON as the last argument):
  `{"type":"agent-turn-complete","thread-id":"…","turn-id":"…","client":"codex_exec","input-messages":[…],"last-assistant-message":"OK"}`.
  `thread-id` matches the hook `session_id`; `OKKUTSU_SESSION_ID` was inherited.
- In the TUI, `notify` also fired for Codex's hidden title-generation turn (different thread id).
  A Finished signal built on `notify` must filter by thread id.
- `-c notify=…` replaces the person's own `notify` for that run.

### 1.7 Codex hooks

- `codex features list` shows `hooks  stable  true`.
- Hooks passed inline with `-c 'hooks.<Event>=[…]'` are skipped unless trusted. They ran only with
  `--dangerously-bypass-hook-trust`. Trust is normally stored per hook hash in
  `~/.codex/config.toml` after review in `/hooks`.
- Payloads seen with the bypass flag: SessionStart (fires on the first turn), UserPromptSubmit,
  PreToolUse, PermissionRequest, Interrupt (after Esc), Stop (`last_assistant_message`), SessionEnd.
- A hook that returns nothing leaves the normal approval dialog in place.

### 1.8 Codex TUI notifications

With `-c tui.notifications=true`, focus-out and `notification_method=auto`, Codex sent a BEL at the
approval request and another at turn completion. OSC 9 was not chosen for an unknown `TERM_PROGRAM`.

### 1.9 Resume commands (from `--help`, not run)

| Agent | Command |
| --- | --- |
| Claude | `claude --continue`; `claude --resume <id or name>` (alone: picker); `--fork-session`; `--session-id <uuid>` sets the id at launch; `--name` sets the display name |
| Codex | `codex resume --last`; `codex resume <id or name>` (alone: picker); `--all`; `--include-non-interactive` for `exec` sessions; `codex fork`; no flag to set the id at launch |

---

## 2. Documented but not verified

### Claude Code

Sources: https://code.claude.com/docs/en/hooks, /terminal-config, /settings, /env-vars.

- Events include SessionStart, UserPromptSubmit, PreToolUse, PermissionRequest, PermissionDenied,
  PostToolUse, Notification, SubagentStart/Stop, Stop, StopFailure, Interrupt, SessionEnd and more.
- Notification types include `permission_prompt`, `idle_prompt`, `auth_success`,
  `elicitation_dialog`, `elicitation_url_dialog`, `agent_needs_input`, `agent_completed`.
- `StopFailure` replaces Stop on API errors (`rate_limit`, `authentication_failed`, …).
- Questions: `AskUserQuestion` and `ExitPlanMode` reach PreToolUse and PermissionRequest.
- Hooks may return `{"terminalSequence": "<OSC 0/1/2/9/99/777 or BEL>"}` (interactive only).
  `type:"http"` hooks POST the same JSON to a URL.
- `preferredNotifChannel`: `auto`, `terminal_bell`, `iterm2`, `iterm2_with_bell`, `kitty`,
  `ghostty`, `notifications_disabled`.
- **OSC 7501 is turned off by** `CLAUDE_CODE_DISABLE_TERMINAL_TITLE=1` (which also stops title
  updates), by running inside tmux, and in versions before 2.1.295.

### OSC 7501 specification

Sources: https://www.superlogical.com/rex/docs/build/program-status (revision 0.4, 10 Oct 2026),
https://pkg.go.dev/tuios.dev/progstatus, https://iterm2.com/documentation-session-status.html.

- Format: `OSC 7501 ; key=value:key=value ST`. Keys: `state` (idle, working, done, blocked, error,
  clear), `kind` (permission, question, auth; with `blocked`), `msg` and `title` (base64), `app`,
  `id` (hierarchical), `progress`.
- Detection: the program sends `OSC 7501;?` then DA1; the terminal replies `OSC 7501;?`
  (optionally `:states=…:kinds=…`).
- Lifetimes: `working`, `blocked`, `idle` end at process exit or the next prompt (OSC 133 A).
  `done` and `error` persist until replaced or cleared (typically when the person types).
  Terminals should rate-limit notifications.

### Codex

Sources: https://developers.openai.com/codex/hooks, /codex/config-advanced, /codex/config-reference.

- Hook events: SessionStart, SessionEnd, SubagentStart, SubagentStop, PreToolUse,
  PermissionRequest, PostToolUse, Pre/PostModelRequest, Pre/PostCompact, UserPromptSubmit, Stop,
  Interrupt. No Notification event.
- Hooks live in `/etc/codex/hooks.json`, `$CODEX_HOME/hooks.json`, `.codex/hooks.json` (trusted
  projects), `[hooks]` in `config.toml`, or a plugin. Non-managed hooks need review and trust.
- `notify` only sends `agent-turn-complete`; project-level config cannot set it.
- `tui.notifications` (bool or list: `agent-turn-complete`, `approval-requested`),
  `tui.notification_method` (`auto`, `osc9`, `bel`), `tui.notification_condition`.
- Codex's ask-the-person tool is `request_user_input`.

### OpenCode (not installed)

Sources: https://opencode.ai/docs/en/plugins/, https://opencode.ai/docs/build/plugins/,
/docs/build/plugins/migrate-v1/, /docs/config/, /docs/cli/.

- Current is V2 with a new plugin API (`Plugin.define({id, setup(ctx)})`,
  `ctx.event.subscribe(…)`). V1 events: `session.idle`, `session.status`, `session.error`,
  `permission.asked`, `permission.replied`. V2 permission event names are unconfirmed.
- `ctx.permission.hook("evaluate", …)` can change decisions; Okkutsu must only observe.
- Plugins live in `.opencode/plugins/`, `~/.config/opencode/plugins/`, or a `plugins` array.
- V1 documents `OPENCODE_CONFIG`, `OPENCODE_CONFIG_CONTENT`, `OPENCODE_CONFIG_DIR`; V2 docs only
  mention `OPENCODE_CLI_CONFIG_CONTENT` (TUI settings). Needs testing.
- V2 runs one shared background server per user, so a per-tab environment variable does not reach
  plugins unless `opencode --standalone` is used.
- Resume: V1 `--continue`, `--session <id>`; V2 `opencode run|mini --continue|--session`.
- Whether OpenCode emits OSC 7501 is unknown. Capture it with `tools/pty_capture.py` once installed.

---

## 3. Recommendation for Okkutsu's pipeline

### 3.1 Primary: implement OSC 7501 in the terminal (no agent configuration)

- Register an OSC 7501 handler in xterm.js. When the body is exactly `?`, write `ESC]7501;?` back
  to the PTY with the same terminator the query used, synchronously, so it arrives before
  xterm.js answers the following DA1.
- Parse `state`, `kind`, `msg` (base64), `id`. Keep one record per id; show the most urgent:
  blocked > error > done > working > idle.
- Clear `working`, `blocked`, `idle` when the foreground process exits; clear `done` and `error`
  when the person types in that tab.
- Send focus-in/out (`CSI I`/`CSI O`) for the visible tab only, when mode `?1004` is on. Both
  agents use it to decide whether the person is away.
- Drop `CLAUDE_CODE_DISABLE_TERMINAL_TITLE` from session environments; warn that tmux disables
  OSC 7501 for Claude.

### 3.2 Secondary: per-session environment plus a tiny hook sender

For session identity and enrichment only.

- Per tab: `OKKUTSU_SESSION_ID=<uuid>` and `OKKUTSU_SOCKET=<app support>/okkutsu.sock` (inheritance
  verified for both agents).
- `okkutsu-hook`: tiny program; reads stdin (or the last argv entry for Codex `notify`), writes one
  JSON line to the socket, exits 0. Never prints to stdout (empty output verified to leave approval
  dialogs to the person). Fails open; 2 s timeout.
- Claude, when Okkutsu launches it: `--settings '<inline json>'` for SessionStart, UserPromptSubmit,
  PermissionRequest, Notification, Stop, StopFailure, Interrupt, SessionEnd, and PreToolUse matching
  `AskUserQuestion|ExitPlanMode`; plus `--session-id <uuid>` so the Resume card knows the id early.
- Codex: do not rely on per-invocation hooks (they need `--dangerously-bypass-hook-trust`). Use
  OSC 7501 for state. Optionally `-c notify=[…]` for the thread id, filtering title-generation turns
  and chaining to the person's own `notify`.
- OpenCode: prefer OSC 7501 if it emits it; otherwise a read-only plugin, after verifying the V2
  config variables and `--standalone`.

### 3.3 Event mapping

| Okkutsu state | OSC 7501 (both) | Claude hooks | Codex hooks / notify |
| --- | --- | --- | --- |
| Needs you: permission | `blocked` + `kind=permission` | `PermissionRequest`; `Notification permission_prompt` (+6 s) | `PermissionRequest` |
| Needs you: question | `blocked` + `kind=question` | PreToolUse `AskUserQuestion`/`ExitPlanMode`; `elicitation_*` | PreToolUse `request_user_input` |
| Needs you: auth | `blocked` + `kind=auth` | `Notification auth_*` | — |
| Error | `error` | `StopFailure` | — |
| Finished | `done` | `Stop` (ignore `SubagentStop`) | `Stop`; `notify` (filter thread id) |
| Working | `working` (+`msg`) | `UserPromptSubmit` | `UserPromptSubmit` |
| Idle / interrupted | `idle` | `Interrupt`; `Notification idle_prompt` | `Interrupt` |
| Gone | `clear` | `SessionEnd` | `SessionEnd` |

Make the state machine idempotent, keyed by `(session_id, prompt_id or turn_id, event)`;
interactive Claude delivered SessionStart and Stop twice.

### 3.4 Fallbacks, in order

1. **BEL.** Claude with `preferredNotifChannel:"terminal_bell"`; Codex with
   `-c tui.notifications=true`. Both verified. A BEL says "attention", not which kind.
2. **OSC 9 / OSC 777** if they arrive. Not seen in this spike.
3. **Titles** (`✳` for Claude without 7501; `[ ! ] Action Required` for Codex). Brittle; last resort.

Media should react only to Needs-you and Finished transitions, debounced and rate-limited.

---

## Side effects of this spike

- **Codex wrote to `~/.codex/config.toml` by itself** when its TUI reached the home screen: a
  48-byte `[tui.model_availability_nux]` block (its "new model" tip counter). The spike did not edit
  or revert it. Okkutsu should expect agent TUIs to write their own configuration.
- Claude and Codex wrote their normal session transcripts under `~/.claude/projects/` and
  `~/.codex/sessions/`.
- In the first Claude TUI run, Claude's auto mode ran `mkdir okkutsu_probe_dir` in `scratch/`
  without a dialog; the spike removed that empty folder. No permission was approved by the spike;
  dialogs that appeared were denied with Esc.
- No file under `~/.claude/`, `~/.codex/hooks.json` or any OpenCode path was edited by the spike.
