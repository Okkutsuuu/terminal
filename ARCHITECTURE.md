# Architecture

Status: accepted after Phase 0 (DECISIONS.md D-003 to D-012). Parts marked verified in
[FEASIBILITY.md](FEASIBILITY.md) ran on a Mac; the rest is design. Last updated 13 December 2026. Decisions and alternatives are in
[DECISIONS.md](DECISIONS.md).

## Shape

A native Swift app (AppKit + WebKit) hosts two kinds of web view: one privileged interface web view
that draws the Zero Gravity chrome and the terminals with xterm.js, and one unprivileged Stage web
view for remote media. PTYs, processes, settings and agent events live in the native host.

```
Okkutsu.app (one process, Swift)
├── App              NSApplication, windows, menus, shortcuts that must work before the UI loads
├── Sessions         PTY per session (forkpty in a tiny C helper), read/write, resize, exit, hang-up,
│                    foreground-process check; signal scanner (OSC 7501, BEL, OSC 9/777) in the read path
├── Bridge           WKScriptMessageHandlerWithReply "okkutsu" ⇄ interface; output coalescing
├── Interface        WKWebView loading okkutsu://app/ (bundled HTML/CSS/TS, xterm.js), strict CSP
├── Stage            WKWebView for remote sites, own WKWebsiteDataStore, isolated control world
│   └── Float panel  NSPanel (.floating, joins all spaces + full-screen auxiliary) that hosts the
│                    same Stage web view when floated
├── Agents           detection on the login PATH; per-agent adapters (resume command, optional hooks
│                    installed with consent, event socket for enrichment)
├── Smart Focus      event → tab notice, media action (pause / mute / notify / off), notification
├── Store            JSON in ~/Library/Application Support/Okkutsu (settings, workspaces, recents)
└── Branding         one JSON file: product name, app name, command, tagline, repository

WebKit processes (separate, sandboxed by the system)
├── Interface content process   trusted bundle only
└── Stage content process       remote sites
```

## Why this shape

- **Native host** gives the lowest memory and fastest start (no bundled browser engine), direct
  access to the macOS features the Stage needs (always-on-top panels over full-screen spaces,
  WebKit's media-control API, isolated script worlds, per-purpose data stores), standard notifications
  and process control, and builds with Swift Package Manager.
- **xterm.js** is the most widely deployed open-source terminal emulator for agent TUIs (it is the
  terminal inside VS Code and its forks). It supports synchronized output (DECSET 2026), which
  Claude Code's renderer uses, plus bracketed paste, OSC handlers and a WebGL renderer.
- **Web interface** lets the approved Zero Gravity design (HTML/CSS tokens, Geist, JetBrains Mono)
  carry over directly, and leaves room for Orbital Motion (canvas/WebGL) later.

## Data flow

**Typing.** xterm.js `onData` → `postMessage` to the host → `write()` on the PTY master.

**Output.** PTY read source (64 KB reads, background queue) → signal scanner → main queue →
per-session buffer → flushed on the next run-loop turn as base64 via `callAsyncJavaScript` →
xterm.js `write()`. No fixed timer (D-009). The interface web view keeps running when hidden
(`inactiveSchedulingPolicy = .none`, D-008). Verified: about 1 ms keystroke round trip, 3–4 MB/s.

**Resize.** xterm.js fit → `resize` message → `TIOCSWINSZ` on the master → kernel sends `SIGWINCH`.

**Stage.** The interface lays out the media column and reports its rectangle; the host places the
native Stage web view there. Overlays (palette, Settings) that must cover the Stage are handled by
the host (see DECISIONS.md, overlay handling).

**Agent state (D-007).** The signal scanner in each session's read path answers the agent's
`OSC 7501;?` query and turns `OSC 7501` reports into presence: `working`, `blocked` (with `kind`
permission / question / auth) → needs you, `done` → finished, `idle`, `clear`. BEL and OSC 9/777
are fallbacks. Verified for Claude Code and Codex. `working`/`blocked`/`idle` clear when the
foreground process exits; `done` clears when the person types in that session.

**Smart Focus (D-010).** On a transition to needs you: the tab becomes the notice; media is
suspended through WebKit (or muted, or left alone, per setting); a system notification if Okkutsu
is not frontmost and the person allowed it. Releasing the suspension restarts only media that was
playing. Verified end to end: 1–2 ms from the agent's bytes to the media action.

**Enrichment (optional).** Each PTY gets `OKKUTSU_SESSION_ID` and the event socket path. For
agents Okkutsu launches, per-agent adapters may add hooks (Claude: `--settings` and
`--session-id`; Codex: `notify`) with consent, sending JSON lines to the socket for the resume
card and previews. Nothing on the socket can cause execution.

## Modules that leave room for v0.2

- Sessions are spawned from a launch description (program, args, env, cwd), so a provider selector
  later only builds different descriptions.
- Agent integration is a per-agent adapter (detect, resume command, hook install, event mapping),
  so more agents or providers add adapters, not branches.
- The interface keeps motion tokens and the Launchpad orbit in isolated modules for Orbital Motion.

## Build and packaging

- Swift Package Manager builds the host. A script assembles `Okkutsu.app` (Info.plist, resources,
  interface bundle, fonts), signs it, and wraps it in a `.dmg` with `hdiutil`.
- Interface TypeScript is bundled with a single bundler step; no framework is required for v0.1.
- Signing: ad-hoc for local builds. Developer ID signing and notarization when an Apple Developer
  account is available.
