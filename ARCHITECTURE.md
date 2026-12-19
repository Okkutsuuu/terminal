# Architecture

Status: built in `app/` (DECISIONS.md D-003 to D-052); this describes 0.3.0 (v0.2, v0.2.1 and
v0.3) as it stands on the working branch. Parts marked verified in
[FEASIBILITY.md](FEASIBILITY.md) and [TESTING.md](TESTING.md) ran on a Mac. Last updated 14
December 2026.

## Shape

A native Swift app (AppKit + WebKit) hosts three web views: a privileged interface web view that
draws the chrome (DESIGN.md), the terminals (xterm.js) and Unified conversations; an
unprivileged Stage web view for remote media; and a sealed helper that only opens pictures.
PTYs, agent processes, settings, presence, project context and Smart Focus live in the native
host.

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
├── Agents         AgentCatalog from config/agents.json (Claude Code, Codex, Grok Build, OpenCode):
│                  what each can do in which mode, and its command lines. AgentProbe asks the
│                  installed program for its version, sign-in, billing and models (D-027, D-028)
├── Unified        UnifiedHost: one UnifiedSession per conversation, each an agent process spoken
│                  to over the Agent Client Protocol on its own pipes (ACPConnection). Messages,
│                  tool reports, plans, permission requests the person answers, options (D-029)
├── Continuity     ContinuityHost over ContinuityStore (one file per project), Git.read (the
│                  code that reads git, and only reads), Handoff and Redactor (the note a person
│                  approves, with secrets taken out), the switching transaction (D-032 to D-037)
├── Vision         ImageHost: what was pasted, dropped or chosen, for which session; ImageWorker,
│                  the sealed web view that opens a picture and gives back pixels; PictureEncoder
│                  writes every file from those pixels; PictureFolder keeps the private files a
│                  terminal's agent reads (D-038 to D-040)
├── Orchestration  OrchestrationHost over OrchestrationStore (one file per project): where
│                  working copies are, the text of a brief, how often a task was started and
│                  how many agents are at work, an agent's report read from the disk, the
│                  person's test command. GitWork: the only code that asks git to change
│                  anything, and only Okkutsu's own branches and folders (D-047 to D-051)
├── Stores         JSON in Application Support/Okkutsu: settings.json, state.json (recents,
│                  resumable agent sessions, workspace layout, model choices, Stage profiles),
│                  continuity/ (project context), orchestration/ (runs). Never terminal
│                  contents. Working copies are in ~/.okkutsu/worktrees/, a path without spaces.
└── Config         bundled branding.json, platforms.json, commands.json, agents.json

WebKit processes (separate, sandboxed by the system)
├── Interface content process   trusted bundle only
├── Stage content process       remote sites
└── Picture helper process      an empty page that may load nothing; pictures are decoded here

Agent processes (children of the app)
├── in a terminal               Native Mode: the agent's own program on a PTY, unmodified
└── on pipes                    Unified Mode: the agent's ACP server, one per conversation
```

`app/` layout:

```
Package.swift
Sources/CPTY/            forkpty wrapper (C)
Sources/OkkutsuCore/     testable logic: SignalScanner, Presence, Settings (+ KeyCombo), AppState
                         (+ Stage profiles), Agents, AgentProbe, PTYSession, ReplayBuffer
                         (+ TerminalModeTracker), ACPConnection, UnifiedSession, LineDiff,
                         Continuity, GitState, Handoff, Pictures (+ PictureFolder),
                         PictureEncoder, Platforms, Orchestration (a run as it is kept, the
                         store, the brief), GitWork
Sources/Okkutsu/         the app: App, Sessions, Interface, Stage, FloatingStage, SmartFocus,
                         UnifiedHost, ContinuityHost, OrchestrationHost, ImageHost, ImageWorker,
                         Menus, Config, SelfTest, main
Tests/OkkutsuCoreTests/  XCTest for OkkutsuCore
Tests/fixtures/          fake-acp-agent.mjs: the stand-in agent the tests and the self-test talk to
web/                     the interface: index.html, css/app.css, js/*.js (ES modules, no bundler).
                         Since v0.2: switch.js and switchmodel.js (the Switch), unified.js and
                         markdown.js (conversations), continuity.js and continuitymodel.js (project
                         context and the handoff sheet), pictures.js (previews), imagework.js (the
                         one function the picture helper runs). Since v0.2.1: motion.js (what
                         arrives, changes and leaves), and orbit.js now answers. Since v0.3:
                         orchmodel.js (the rules of a run, as plain functions) and
                         orchestration.js (the Agents panel)
web/test/                Node tests for the pure interface modules
web/test/harness/        the interface in a browser with a stand-in host (Playwright), for CI
../design/brand/         the brand package: logo SVGs and PNGs, the app icon (.icns)
config/                  branding, platforms, commands, agents
scripts/                 build.sh (app bundle, optional DMG), selftest.sh and its summary, CI helpers
```

## Why this shape

- **Native host** gives the lowest memory and fastest start (no bundled browser engine), direct
  access to the macOS features the Stage needs (floating panels, WebKit's media-control API,
  isolated script worlds, per-purpose data stores), standard notifications and process control,
  and builds with Swift Package Manager.
- **xterm.js** is the most widely deployed open-source terminal emulator for agent TUIs. It supports
  synchronized output (DECSET 2026), bracketed paste, OSC handlers and a WebGL renderer.
- **Web interface** lets the approved design (HTML/CSS tokens, Hanken Grotesk, JetBrains Mono;
  DESIGN.md 21) carry over directly. Orbital Motion (v0.2.1) is CSS and about a hundred lines of script on
  top of it, with no animation library.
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
interface shows a still picture of it (`stage.cover`). Sound keeps playing (D-016). The picture
is made by the page's own process, so it is waited for 0.3 s and no longer; and it is a
picture of one web view, dropped when the Stage gets another (the host counts its web views
and sends the count with the Stage's state).

**Agent state (D-007).** The scanner answers `OSC 7501;?` and turns `OSC 7501` reports into
presence: `working`, `blocked` (permission / question / auth) → needs you, `error`, `done` →
finished, `idle`, `clear`. BEL and OSC 9 / 99 / 777 are fallbacks for programs that do not
report. Presence is never guessed from screen text.

**Smart Focus (D-010).** On needs you: the tab shows the notice and #live announces it; media is
suspended through WebKit, or muted, or left alone, per setting; a system notification if allowed
and Okkutsu is not frontmost. On clear, media resumes only if `smartFocus.resume` is on, and
never media the person paused. Quieted media is drawn desaturated.

**Choosing an agent (the Switch, D-028).** The catalog says what each agent can do; the probe
says what the installed one says about itself. The Switch shows only that: a mode an agent's
provider does not allow with the person's sign-in is not offered, a model list comes from the
agent, and a reasoning control appears only where the agent has one. A choice becomes a launch
description: a command line for a terminal (Native Mode), or a conversation (Unified Mode).

**A Unified conversation (D-029, D-030).** `UnifiedSession` starts the agent's ACP server,
speaks JSON-RPC over its pipes, and turns what comes back into items (message, thought, tool
report, plan, question). The host keeps the items for redrawing and sends changes to the
interface, which draws them; nothing an agent says is run or approved by Okkutsu. A permission
request waits for the person's own answer. Model and effort are the agent's own session
options. Presence comes from the conversation's state, not from terminal output.

**Project context and a handoff (CONTINUITY.md).** Context is the person's notes and tasks, the
list of agent sessions that worked in the project, and the handoffs they approved, one file per
project on this Mac. A switch builds a note from that and from what git reports (read through
`Git.read`, which sets git up so that a repository cannot make it run anything), filters
secrets, and shows the whole text on a sheet. Only what the person approves is given to the
next agent: as its first message in a conversation, or as its command-line argument in a
terminal. The first agent's session is left as it is; the working folder is compared before
and after.

**Pictures (D-038 to D-040).** A paste, a drop or a chosen file reaches `ImageHost`. The bytes
go to the picture helper, which decodes and scales them and gives back pixels; the host checks
the pixel count and writes the PNG or JPEG itself. For a conversation the picture waits in
memory and goes as an image block with the next message; "received" is shown only on the
agent's own sign that it took the turn. For a terminal it becomes a private file and its path
is pasted; raw picture bytes never go into a PTY.

**The Stage's sites and profiles (D-041 to D-043, D-045).** A platform is a front page and the
hosts that belong to it, over https; its "tested" flags decide whether Okkutsu's pause and
mute, and Smart Focus quieting, are offered there. A profile is a website data store; changing
it, or signing it out while it is in use, replaces the Stage's web view (`closeStage`,
`reopenStage` in `App.swift`), and the web view that is let go keeps a delegate that refuses
everything. A page never gets a second window, and a page handed to the browser is from then
on the browser's.

**What the Stage says about a page.** `StageController.currentURL` is the address of the page
that has arrived: WebKit's own `url` already names a page while a load is only on its way, so
the controller follows the navigation delegate (start, commit, failure) and keeps the last
arrived address meanwhile. `place` is the site's name made from it (`Platforms.host`, or the
platform's name); the interface and the floating bar show that and never compute a name of
their own. What the page reports through the isolated world is cut to known fields
(`Platforms.line` for its words) and passed on at most ten times a second.

**A run of several agents (ORCHESTRATION.md, D-047 to D-051).** The interface keeps the run
and applies its rules (`orchmodel.js`: `apply` gives the run after an event, `schedule` says
which tasks may start); it saves the run to the host after every change. The host holds what
must not depend on the interface. For a task that is to start, `orch.brief` makes its working
copy if it has none (`GitWork.make`), commits what is there to the copy's branch, builds the
brief (`TaskBrief`) and keeps it under a token. The person reads it on the handoff sheet; on
Send the agent is started through the same two paths as any handoff, a terminal with the
text as its first message or a conversation, and the host counts the start and puts the
agent in its task's folder whatever folder was named. A timer looks every two seconds for the
report file of each agent at work, reads it, takes it out of the folder and tells the
interface (`okk.orch`). `orch.check` commits the attempt's work to the copy's branch and asks
git what changed; `orch.test` runs the person's test command in a terminal session that ends
with it, and its exit status comes back the same way. `orch.review` gives the changes of a
working copy and the tree git made of them and the folder's commit; `orch.integrate` stages
that same tree in the person's folder; `orch.remove` takes a copy's folder, then its branch.
Every git call that changes something is in `GitWork`; every one that reads is `Git.read` or
goes through its guards.

**Startup.** `general.startup`: restore (the last workspaces come back as shells in their saved
folders, and the Stage page loads held, so it never starts making sound), Launchpad, or a fresh
terminal. Restore falls back to the Launchpad when there is nothing to restore. Agents are not
restarted; their resumable sessions show on the Launchpad (D-014).

## Modules that leave room for what comes next

- Sessions are spawned from a launch description (program, args, cwd), and agents are catalog
  entries; v0.2's Switch only builds different descriptions. v0.3's orchestration starts
  sessions the same way, each in a working copy of its own.
- `Git.read` is the one place git is read. What changes a repository (v0.3's working copies)
  is `GitWork`, a separately reviewed path beside it that does not widen `Git.read`.
- A run's rules know nothing of who starts a task. A later version that plans or assigns
  would add events to `orchmodel.js`; the host's limits and the brief's token rule stay as
  they are.

## Motion (v0.2.1, D-046)

The interface draws its bar, tabs, Launchpad and Stage column again from nothing on every
change, so nothing on the page knows by itself that it is new or that it changed. Three small
things carry the motion across that, all in `web/js/motion.js`:

- `mark(element, key, value, class)` remembers the value last drawn under a key. A drawing
  with another value gets the class, which is a CSS animation; a drawing with the same value
  inside the animation's time gets the class with a negative delay, so the animation carries
  on from where it was instead of starting over. `forget(prefix)` drops the keys of something
  closed.
- `fadeAway(element)` is how anything leaves. The element is moved, in the same turn, out of
  the page into a closed shadow tree that is inert and hidden from assistive technology, and
  fades there for 120 ms. The page's own lookups (is a panel open, which button has the
  keyboard) are true from the moment of closing. The tree has its own copy of the style sheet
  and of the root's appearance attributes, so what fades looks as it did.
- `easeLayout()` puts a class on the terminal area for one layout change made in a single
  step. With it, sheets ease their width and height (never their corner), dividers ease their
  place, and the host is told that the Stage's view may fade in. A drag, a window resize and a
  change of tab do not ask for it.

The orbit (`web/js/orbit.js`, a canvas cropped to the orbit; D-024) is a closed formula of
time and of at most three things acting on it (pointer, agent, ripple), so any frame can be
skipped. `OrbitView` draws ten times a second by a timer when left alone and with the
display's frames only while something acts on it.

The native side has one part in it: `StageHost` fades the Stage's web view in where it lands.
The view is never moved or resized in steps. `AppController` adds Low Power Mode to what it
tells the interface about the system's accessibility settings.

## Build and packaging

- `app/scripts/build.sh` builds the host with SwiftPM, assembles `Okkutsu.app` (Info.plist,
  icon, interface, config, xterm.js, fonts and their licences), signs it ad hoc, and with `--dmg`
  wraps it in a `.dmg`. Names and the bundle id come from `config/branding.json`.
- Web packages are installed from the lock file (`npm ci`), so two builds use the same versions.
- CI (`.github/workflows/ci.yml`, D-025) builds and tests every push on a hosted Mac.
- Developer ID signing and notarization need an Apple Developer account (not available yet).
