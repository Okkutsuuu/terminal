# Security

Last updated 13 December 2026. Applies to v0.1.1. The audit behind the v0.1.1 changes is
[AUDIT-V0.1.md](AUDIT-V0.1.md). Verification status of each control is in
[FEASIBILITY.md](FEASIBILITY.md) and [TESTING.md](TESTING.md).

Okkutsu runs privileged local terminals and authenticated internet content in one app. The line
between them is the most important boundary in the product.

## Assets

| Asset | Where it lives |
|---|---|
| Shell execution (PTYs, spawning processes) | Host process only |
| Source code and files on disk | Reached only through PTY sessions the person drives |
| Environment variables, AI credentials (`~/.claude`, `~/.codex`, API keys in env) | Inherited by PTY children; never sent to any web view |
| Agent permission prompts | Inside the agent's own TUI, in the terminal |
| Stage sign-ins (site cookies) | The Stage's own website data store |
| Okkutsu settings, recent projects, window layout | `~/Library/Application Support/Okkutsu/` |
| Recent terminal output (the last 512 KB per session, for recovery; D-022) | Host memory only; never written to disk, gone when the session ends |

## Trust zones

```
 ┌───────────────────────── Host process (Swift, native) ─────────────────────────┐
 │  PTY sessions · process management · settings store · agent event socket       │
 │                                                                                 │
 │   ▲ WKScriptMessageHandler "okkutsu"                 ▲ isolated-world handler   │
 │   │ (validated: main frame, okkutsu://app only)      │ "stage" (read-only report)│
 ├───┼───────────────────────────────┐   ┌──────────────┼──────────────────────────┤
 │ Interface web view  (TRUSTED)     │   │ Stage web view  (UNTRUSTED)              │
 │ okkutsu://app/ bundled files only │   │ remote sites, own data store,            │
 │ strict CSP, no network            │   │ no handlers in the page world            │
 └───────────────────────────────────┘   └──────────────────────────────────────────┘
```

1. **Host** (trusted). Owns every privileged capability.
2. **Interface web view** (trusted, privileged). Renders the chrome and terminals with xterm.js.
   Loads only files bundled in the app through the `okkutsu://app/` scheme. Content Security
   Policy forbids network access, remote scripts, frames and form posts. Navigation away from
   `okkutsu://app/` is cancelled.
3. **Stage web view** (untrusted). Remote sites. Separate WebKit web view and website data store.
   No message handlers exist in the page's JavaScript world. Okkutsu's control script runs in an
   isolated `WKContentWorld` the page cannot see. Navigation is limited to web schemes; pop-ups
   never create windows.

## Rules

- Remote content never loads in the interface web view. Links found in terminal output open in
  the person's browser, not in the interface.
- The Stage has no path to the PTY, the file system, settings or agent events. The only things
  that cross from the Stage to the host are: page title, URL, whether media is playing, muted
  state, and video dimensions. The only things the host does to the Stage are: load a URL,
  pause/suspend media through WebKit's API, set muted, show, hide, float, dock.
- The host's interface message handler accepts messages only from the main frame of
  `okkutsu://app`. Anything else is rejected and counted.
- Okkutsu never shows password fields for other services, never imports or reads browser cookies,
  never spoofs another browser's user agent to get past a sign-in block, and never bypasses DRM,
  ads or platform restrictions.
- Where a site refuses sign-in in an embedded view, the documented fallback is used: watch signed
  out in the Stage, or open the site in the person's browser.
- Okkutsu never approves an agent action, never sends keystrokes to an agent on its own, and shows
  no Approve or Deny of its own. The host writes to a PTY only two kinds of bytes: what the person
  types or pastes, and terminal protocol replies a terminal is expected to give (device attributes
  from xterm.js, the `OSC 7501;?` capability reply from the host). Neither can answer a prompt.
- Pasted text cannot end its own paste. When a program has bracketed paste on, every "end of
  paste" marker inside the pasted text is removed before it is sent, so text copied from a web
  page cannot make part of itself arrive as typed commands. This holds for the menu, the shortcut
  and paste events from the page.
- The Stage is refused the microphone and camera without asking, and a Stage page that crashes
  its process twice in ten seconds is not loaded a third time.
- Status reports and notifications in terminal output (OSC 7501, 9, 99, 777) can be written by
  any program in the session, so they only ever change what is shown and what media does. Nothing
  is approved, typed or run because of them.
- Agent hooks are installed only after explicit consent on a sheet that shows the exact file and
  lines. Existing configuration is never overwritten. Removal is offered.
- Agent state is read from terminal output (OSC 7501), not from a channel an outside process can
  write to. Status messages are display text only; they are never executed or used as commands.
- The optional agent event socket is a Unix domain socket in a directory only the user can read (mode 0700,
  socket 0600), with a per-launch token passed to sessions through the environment. Events are
  data; nothing received on the socket can cause command execution.
- No telemetry. Nothing leaves the Mac except what the person's own sessions and the Stage's sites
  do.
- The repository never contains credentials, tokens, personal paths or private machine details.

## Known risks to watch

| Risk | Mitigation |
|---|---|
| A bug in the interface (e.g. rendering terminal output as HTML) would expose the PTY bridge to injected script | xterm.js renders to a canvas/DOM text, never `innerHTML` of output; CSP blocks inline and remote scripts; keep the interface free of `eval` and HTML injection |
| Terminal output containing OSC 8 hyperlinks or `file://` URLs | Open only `http(s)` links, in the person's browser, after a click |
| Clipboard escape sequences (OSC 52) writing the clipboard from a remote shell | Off by default; ask before allowing |
| A WebKit vulnerability in the Stage process | Separate process and data store; keep macOS updated; the Stage holds no secrets of Okkutsu's |
| Hook scripts are code that runs on agent events | None in v0.1: Okkutsu writes no agent configuration (D-017). If added later: a tiny, read-only sender, shown in a consent sheet, never executing data it receives |
| Unsigned / ad-hoc signed builds trigger Gatekeeper | Document the steps; notarize when a Developer ID exists |
| A program floods output to exhaust memory | Reading is paced by what the terminal has drawn (D-023) |
| Output crafted to crash the renderer, replayed on every recovery | Replay is skipped after two crashes in 30 seconds; the app asks after four in a minute (D-022) |
| A different program installed under an agent's name (`claude`, `codex`, `grok`) is shown as that agent | Detection is by name on the login `PATH` in v0.1.1; v0.2 asks each program for its version before offering it |
| The Stage can open `http://` pages and addresses on the local network | Same as a browser would; the Stage holds no Okkutsu secrets and cannot reach the bridge. Revisit with v0.2's Stage work |
| CI actions are named by version tag, not commit hash | First-party actions only, read-only token, no secrets (D-025); pin before a public release |

## Checked on every self-test run

From the Stage page's own world, where a site's scripts run: no `okkutsu` or `stage` message
handler is visible, Okkutsu's `__okk` controls are not defined, and `okkutsu://app/` cannot be
fetched (TESTING.md, A-2). Bridge messages from anywhere but the interface's main frame are
refused and counted (`rejected_messages`). The Stage page asking for the microphone is refused.
A paste containing an end-of-paste marker reaches the program as one paste.

## Reporting

Until a security contact exists, report privately to the repository owner rather than in a public
issue.
