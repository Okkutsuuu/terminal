# Architecture

Status: built in `app/` (DECISIONS.md D-003 to D-026); this describes v0.1.1. Parts marked
verified in [FEASIBILITY.md](FEASIBILITY.md) and [TESTING.md](TESTING.md) ran on a Mac. Last
updated 13 December 2026.

## Shape

A native Swift app (AppKit + WebKit) hosts two web views: a privileged interface web view that
draws the Zero Gravity chrome and the terminals with xterm.js, and an unprivileged Stage web view
for remote media. PTYs, processes, settings, presence and Smart Focus live in the native host.

```
Okkutsu.app (one process, Swift)
├── App            AppController: the one window, the bridge ("okkutsu" message handler), menus,
│                  settings and state stores, crash recovery of the interface process
├── Sessions       SessionHost: one PTYSession per terminal (forkpty in CPTY), login shell, resize,
│                  hang-up; a SignalScanner, a PresenceMachine and a ReplayBuffer in each read
│                  path; reading paced by what the interface has drawn
├── Interface      WKWebView on okkutsu://app/ (bundled HTML, CSS, ES modules, xterm.js), strict CSP
├── Stage          StageController: WKWebView for remote sites, the persistent data store of the
│   │              Stage profile in use (D-042; another profile is another controller),
│   │              control script in the isolated world "okkutsu-stage"
│   ├── StageHost  places the web view docked in the window, or in the float panel
│   └── Float      NSPanel (.floating) with its own bar; drag, resize, snap to corners
├── Smart Focus    presence → media action (pause / mute / notify / off), optional resume,
│                  optional system notification
├── Agents         catalog (Claude Code, Codex, OpenCode), detection on the login PATH, resume commands
├── Stores         JSON in Application Support/Okkutsu: settings.json, state.json (recents,
│                  resumable agent sessions, workspace layout). Never terminal contents.
└── Config         bundled branding.json, platforms.json, commands.json

WebKit processes (separate, sandboxed by the system)
├── Interface content process   trusted bundle only
└── Stage content process       remote sites
```

`app/` layout:

```
Package.swift
Sources/CPTY/            forkpty wrapper (C)
Sources/OkkutsuCore/     testable logic: SignalScanner, Presence, Settings (+ KeyCombo), AppState,
                         Agents, PTYSession, ReplayBuffer (+ TerminalModeTracker)
Sources/Okkutsu/         the app: App, Sessions, Interface, Stage, FloatingStage, SmartFocus,
                         Menus, Config, SelfTest, main
Tests/OkkutsuCoreTests/  XCTest for OkkutsuCore
web/                     the interface: index.html, css/app.css, js/*.js (ES modules, no bundler)
web/test/                Node tests for the pure interface modules (layout, keys, fuzzy, paste, orbit)
web/test/harness/        the interface in a browser with a stand-in host (Playwright), for CI
../design/brand/         the brand package: logo SVGs and PNGs, the app icon (.icns)
config/                  branding, platforms, commands
scripts/                 build.sh (app bundle, optional DMG), selftest.sh and its summary, CI helpers
```

## Why this shape

- **Native host** gives the lowest memory and fastest start (no bundled browser engine), direct
  access to the macOS features the Stage needs (floating panels, WebKit's media-control API,
  isolated script worlds, per-purpose data stores), standard notifications and process control,
  and builds with Swift Package Manager.
- **xterm.js** is the most widely deployed open-source terminal emulator for agent TUIs. It supports
  synchronized output (DECSET 2026), bracketed paste, OSC handlers and a WebGL renderer.
- **Web interface** lets the approved Zero Gravity design (HTML/CSS tokens, Geist, JetBrains Mono)
  carry over directly, and leaves room for Orbital Motion later.
- **Plain ES modules, no bundler.** The interface is a few thousand lines; WebKit loads modules
  from the bundle directly, so there is no build step to keep in sync (D-019).

## Data flow

**Typing.** xterm.js `onData` → `input` message → `write()` on the PTY master. `onBinary` input
is sent as bytes, one per character.

**Output.** PTY read source (background queue) → signal scanner and replay buffer → main queue →
per-session buffer → flushed on the next run-loop turn through `callAsyncJavaScript`, as text when
the chunk is valid UTF-8, base64 otherwise, with its size in bytes → xterm.js `write()`. No fixed
timer (D-009). The interface web view keeps running when hidden (`inactiveSchedulingPolicy =
.none`, D-008).

**Flow control (D-023).** When xterm.js has parsed a chunk, the interface sends `ack` with its
size. A session with more than 1 MiB sent but not acknowledged stops reading its PTY until that
falls under 256 KiB; the kernel then makes the writing program wait. Only that session pauses.

**Ending.** Each session's descriptor belongs to one object and is closed once, when its read
source is cancelled. An exit is reported after the process has ended and its remaining output has
been read (up to 4 MiB or a quarter second), so the last lines are not lost. Closing a tab sends
`SIGHUP` to the shell and the foreground job; a shell that ignores it is ended after two seconds.

**When the interface's process dies (D-022).** Sessions keep running. The host stops sending,
reloads the interface and gives it the list of live sessions; the interface puts them back into
the saved layout, asks for each one's replay (`attach`), and the host nudges each program to
redraw. Twice in 30 seconds: no replay. Four times in a minute: the app asks before reloading.

**Resize.** xterm.js fit → `resize` message → `TIOCSWINSZ` → the kernel sends `SIGWINCH`.

**Layout.** The interface owns layout (`web/js/layout.js`): sheets in a split tree, the docked
Stage column beside them, or a floating Stage when docking would leave a sheet under
`stage.minColumns` columns (the 80-column rule, 0 turns it off). It reports the media rectangle
with `stage.layout`; the host moves the native Stage view there. It also reports the top bar's
button rectangles so the rest of the bar drags the window.

**Overlays.** Menus, dialogs, the palette and Settings open one at a time over a veil. A native
view cannot sit under HTML, so while an overlay is open the host hides the docked Stage and the
interface shows a still picture of it (`stage.cover`). Sound keeps playing (D-016).

**Agent state (D-007).** The scanner answers `OSC 7501;?` and turns `OSC 7501` reports into
presence: `working`, `blocked` (permission / question / auth) → needs you, `error`, `done` →
finished, `idle`, `clear`. BEL and OSC 9 / 99 / 777 are fallbacks for programs that do not
report. Presence is never guessed from screen text.

**Smart Focus (D-010).** On needs you: the tab shows the notice and #live announces it; media is
suspended through WebKit, or muted, or left alone, per setting; a system notification if allowed
and Okkutsu is not frontmost. On clear, media resumes only if `smartFocus.resume` is on, and
never media the person paused. Quieted media is drawn desaturated.

**Startup.** `general.startup`: restore (the last workspaces come back as shells in their saved
folders, and the Stage page loads held, so it never starts making sound), Launchpad, or a fresh
terminal. Restore falls back to the Launchpad when there is nothing to restore. Agents are not
restarted; their resumable sessions show on the Launchpad (D-014).

## Modules that leave room for v0.2

- Sessions are spawned from a launch description (program, args, cwd), so a provider selector
  later only builds different descriptions.
- Agents are catalog entries (detect, resume command, status id), so more agents add entries.
- The Launchpad orbit lives in its own module (`orbit.js`, a canvas; D-024) for Orbital Motion.

## Build and packaging

- `app/scripts/build.sh` builds the host with SwiftPM, assembles `Okkutsu.app` (Info.plist,
  icon, interface, config, xterm.js, fonts and their licences), signs it ad hoc, and with `--dmg`
  wraps it in a `.dmg`. Names and the bundle id come from `config/branding.json`.
- Web packages are installed from the lock file (`npm ci`), so two builds use the same versions.
- CI (`.github/workflows/ci.yml`, D-025) builds and tests every push on a hosted Mac.
- Developer ID signing and notarization need an Apple Developer account (not available yet).
