# Decisions

Numbered records. Each says what was decided, why, what else was considered, and how sure we are.
Status values: **proposed** (waiting on evidence or the owner), **accepted**, **superseded**.

## D-001 Zero Gravity is the approved design (accepted, 13 Dec 2026)

The product owner approved Zero Gravity as the v0.1 design direction. DESIGN.md is the visual
specification. No further redesign; changes only for verified technical limits, recorded here.

## D-002 Branching (accepted, 13 Dec 2026)

`main` is the stable branch, created from the approved design commit. Work happens on short-lived
branches (`phase0/…`, `feat/…`, `fix/…`) merged by pull request. The original design branch
`claude/peaceful-curie-actsyn` is kept unchanged. No force-pushes, no history rewrites.

Open: GitHub's default branch is still `claude/peaceful-curie-actsyn`. Switching it to `main` is a
repository setting for the owner to confirm.

## D-003 Host: native Swift app with WebKit (accepted, 13 Dec 2026)

**Decision.** Build the host in Swift (AppKit + WebKit), compiled with Swift Package Manager. The
interface is HTML/CSS/TypeScript in a privileged WKWebView loaded from the app bundle; remote media
runs in a separate, unprivileged WKWebView.

**Why.** Lowest memory and fastest start of the options (no bundled browser engine); direct use of
macOS features the Stage and Smart Focus need (floating panels over full-screen spaces, WebKit media
API, isolated script worlds, separate website data stores, system notifications); builds with tools
already on the development Mac; the approved HTML/CSS design carries over.

**Considered.**

| Option | For | Against |
|---|---|---|
| Swift + WKWebView + xterm.js (chosen) | Small, fast, native windowing and media control, strongest isolation tools | We write the bridge (~200 lines); WebKit rather than Chromium rendering |
| Tauri 2 + xterm.js | Same web UI, framework handles bundling and IPC | Adds a Rust toolchain; multiple web views per window is still an unstable feature; IPC scripts are injected into every web view including remote ones, guarded by capability checks; floating over full-screen needs native code anyway |
| Electron + xterm.js + node-pty | Most proven stack for terminals; Chromium | Bundles Chromium: roughly 200–300 MB on disk and several hundred MB of memory before any work; conflicts with the low-resource priority on a 16 GB machine |
| Swift + SwiftTerm (fully native terminal) | Smallest possible app | Less exercised with agent TUIs than xterm.js; the approved web design and future Orbital Motion would have to be rebuilt in AppKit/SwiftUI |
| Ghostty's libghostty | Excellent emulator | Embedding API not stable for third parties; needs the Zig toolchain |

**Confidence.** High for the terminal engine, process control and isolation; medium for media,
which varies by platform. Evidence: FEASIBILITY.md. Revisit only if the target M3 shows drawing
latency or memory problems the development Mac did not.

## D-004 Terminal emulator: xterm.js 6 (accepted, 13 Dec 2026)

MIT licensed, maintained, used by VS Code's integrated terminal. 6.0.0 implements synchronized
output (DECSET 2026). Addons used: fit, WebGL renderer, Unicode 11 widths. Verified in WKWebView:
WebGL renderer, synchronized output and bracketed paste recognized, Claude Code and Codex TUIs run.

## D-005 PTY: forkpty in a small C helper (accepted, 13 Dec 2026)

Only async-signal-safe calls run between fork and exec, so the child side is C rather than Swift.
Sessions start the person's login shell as a login shell (`-zsh`), like Terminal.app, so `PATH`
comes from their own profile. Environment: `TERM=xterm-256color`, `COLORTERM=truecolor`,
`TERM_PROGRAM=Okkutsu`, `OKKUTSU_SESSION_ID`.

## D-006 Stage isolation (accepted, 13 Dec 2026)

Separate WKWebView and WKWebsiteDataStore; no script message handlers in the page world; control
script in an isolated WKContentWorld; media control through WebKit's own API
(`pauseAllMediaPlayback`, `setAllMediaPlaybackSuspended`, `requestMediaPlaybackState`); navigation
limited to web schemes; pop-ups never open windows. Verified: the page's world has no `window.webkit`,
fetching and navigating to `okkutsu://` fail. Production uses `WKWebsiteDataStore(forIdentifier:)`
so Stage sign-ins persist apart from everything else.

## D-007 Agent state comes from the terminal, detected in the host (accepted, 13 Dec 2026)

**Decision.** Presence and Smart Focus read OSC 7501 (Program Status Protocol) from session output,
scanned natively in the PTY read path. The host answers the `OSC 7501;?` capability query itself.
BEL, OSC 9 and OSC 777 are fallbacks. Agent hooks are optional enrichment (session id for resume,
last message), installed only with consent.

**Why.** Claude Code and Codex both report working / blocked / done over OSC 7501 with no
configuration (verified). It needs no edits to the person's agent setup and cannot answer anything.
Scanning in the host keeps detection working when the interface web view is hidden or throttled,
and lets the query reply reach the agent before xterm.js answers the DA1 that follows it.

**Considered.** Hooks as the main path (needs config changes; Codex per-invocation hooks need a
trust bypass Okkutsu will not use). Parsing in xterm.js only (depends on web view scheduling).

## D-008 Interface web view keeps running when hidden (accepted, 13 Dec 2026)

`inactiveSchedulingPolicy = .none` on the interface web view. A terminal has to consume output in
the background. With WebKit's default, an occluded window took 47 s for 2.2 MB and 1.7 s to show
the first prompt; with `.none`, under a second and about 0.1 s. The Stage keeps WebKit's default.

## D-009 No fixed output-coalescing timer (accepted, 13 Dec 2026)

Output is flushed to the interface on the next main run-loop turn, so whatever arrived meanwhile is
batched without a fixed delay. A 4 ms timer, stretched by App Nap when the window was in the
background, added 50–100 ms to keystroke echo. Throughput (3–4 MB/s) is tuned in Phase 1 with
adaptive batching and binary transfer, measured against latency.

## D-010 Smart Focus quiets media by suspending it (accepted, 13 Dec 2026)

"Pause" in Smart Focus uses `setAllMediaPlaybackSuspended`. Releasing the suspension restarts only
media that was playing; media the person paused stays paused (verified). This implements "never
resume something the person paused" without per-site code. The page sees its media as paused,
so its own controls stay truthful. "Mute" sets `muted` from the isolated world. The settings
choices (Pause, Mute, Notification only, Disabled; optional resume) are unchanged.

## D-011 Stage plays sites' own pages, not embed players (accepted, 13 Dec 2026)

A YouTube embed URL opened on its own renders nothing in the Stage; the watch page plays
(verified). The Stage loads platforms' own pages and lets their navigation work, as DESIGN.md
already specifies. Okkutsu does not host embeds on a web origin it does not own.

## D-012 Codex per-invocation hooks are not used (accepted, 13 Dec 2026)

They run only with `--dangerously-bypass-hook-trust`, which would also run every other unreviewed
hook. OSC 7501 covers Codex's states. `notify` may be used for the thread id, filtering Codex's
hidden title turn and chaining to the person's own `notify`.

## D-013 One window, workspaces as projects (accepted, 13 Dec 2026)

v0.1 has one window. A workspace is a project folder with its own sessions in a split tree; the
project button switches workspaces and the tabs show the current workspace's sessions. This keeps
one Stage, one Smart Focus and one bar, as DESIGN.md draws them. More windows can come later
without changing the session model.

## D-014 Restore brings sessions back as shells (accepted, 13 Dec 2026)

At launch with `general.startup` = restore, each saved workspace comes back with its layout and a
login shell in each session's last folder. Agents are not restarted and nothing is typed into the
shells: the agents' own resume commands (`claude --continue`, `codex resume --last`) are offered on
the Launchpad and in the palette instead. Terminal contents are never saved. The Stage page reloads
held, so it never starts playing at launch.

## D-015 The docked Stage's media fills the column height (accepted, 13 Dec 2026)

The Stage shows the platform's own page (D-011), not a bare video, so the media area takes the
column's height (window height − 220) instead of a fixed 16:9 box. This is the owner's "use
landscape height better" refinement. Minimum sizes stay as in DESIGN.md (400×225 landscape,
270×360 vertical); below them the Stage floats.

## D-016 Overlays cover the docked Stage with a still picture (accepted, 13 Dec 2026)

A native web view always draws above HTML in the window, so a menu, dialog, the palette or
Settings would be cut by the docked Stage. While an overlay is open the host hides the docked
Stage and the interface shows a snapshot of it in its place. Sound keeps playing. The host also
remembers the overlay, so a Stage that docks while one is open goes under it too (found by the
self-test on 13 Dec 2026, fixed and checked). The floating Stage is a separate panel and stays
above, like any picture-in-picture window; it can be moved.

## D-017 No agent hooks or config changes in v0.1 (accepted, 13 Dec 2026)

Claude Code and Codex already report their state with OSC 7501, which Okkutsu reads natively
(D-007). Installing hooks would mean editing the person's agent configuration, which needs a
consent flow, for no gain in v0.1. Okkutsu therefore never writes agent configuration in v0.1.
Hooks stay an option for richer previews later, behind consent.

## D-018 Stage controls only where tested (accepted, 13 Dec 2026)

Pause and mute from Okkutsu, and Smart Focus's pause and mute, are offered for a platform only when
`config/platforms.json` marks them tested; otherwise the Stage says to use the site's own controls
and Smart Focus can only notify. YouTube pause and mute were verified on 13 Dec 2026 (TESTING.md).
YouTube's player puts back its own volume state after a pause, so Okkutsu's mute is re-applied
when the page unmutes itself, unless the person clicked or typed in the page within the last
second (their own unmute wins).

## D-019 Interface as plain ES modules (accepted, 13 Dec 2026)

ARCHITECTURE.md planned TypeScript with one bundler step. The interface ended up small enough
that WebKit loading ES modules straight from the bundle is simpler: no build step, no source maps,
and the files in the app are the files in the repository. Pure modules (layout, keys, fuzzy) have
Node tests. TypeScript can come back if the interface grows.

## D-020 Interface rendering on a timer, not an animation frame (accepted, 13 Dec 2026)

WebKit holds `requestAnimationFrame` while the window is fully covered, so a render queued that
way did not happen until the window was seen again (the self-test caught a stale screen after the
last workspace closed). Renders are queued with `setTimeout(0)`, which still batches several
changes into one render.

## D-021 The sleeping cat replaces the ring mark (owner decision, 13 Dec 2026)

The owner supplied the final logo package (`design/brand/Okkutsu-Final`: logo, horizontal
lockup, standalone cat, toolbar cat, light and dark variants, macOS icon). The app icon is the
package's `.icns`, and the one `mark()` component draws the cat wherever the mark appeared: the
Launchpad brand line, the project button, "Show the Launchpad" in menus and the palette, and the
Smart Focus pill (grey and dimmed when off). The interface's colour tokens (`signal` and the
rest) are unchanged: the package defines the logo's colours, not the interface's, and Zero Gravity
stays as approved. The Launchpad orbit art stays as drawn.

## D-022 Sessions outlive the interface's process (accepted, 13 Dec 2026, v0.1.1)

In v0.1, when WebKit's process for the interface ended, the host hung up every session and
reloaded: a crash in the drawing layer killed running agents. Sessions belong to the host, so
they now stay. Each session keeps its last 512 KB of output in memory (`ReplayBuffer`), together
with the terminal modes that were in force where that output begins (`TerminalModeTracker`:
alternate screen, mouse reporting, bracketed paste, cursor keys, keypad, scroll region, cursor
shape, keyboard protocol). The reloaded interface is told which sessions are alive, adopts them
into the saved layout without starting anything, asks for each one's replay, and the host then
nudges each program to redraw (a resize one column narrower and back, which sends `SIGWINCH`).

- The replay starts between escape sequences and between characters, so it cannot begin
  mid-sequence. Synchronized-output mode is not replayed (a held screen would stay held).
- Scrollback older than the buffer is lost in a recovery. Recorded as a limit, not hidden.
- Guard against a crash loop: after two crashes in 30 seconds the replay is skipped (the output
  itself may be what crashes the renderer); after four in a minute the app asks before trying
  again. Sessions keep running either way.
- The buffer is memory only. Terminal contents are still never written to disk (SECURITY.md).

Considered: a headless terminal emulator in the host that could repaint any screen exactly. More
faithful, but a second emulator to keep in step with xterm.js; not justified for a rare event.

## D-023 Output is flow-controlled by what the terminal has drawn (accepted, 13 Dec 2026, v0.1.1)

v0.1 read from every PTY as fast as the kernel allowed and queued the output for the interface.
A program that writes faster than the terminal draws (`yes`, a runaway log) grew the host's and
WebKit's memory without limit. Now the interface acknowledges bytes once xterm.js has parsed
them (`ack`), and a session whose unacknowledged output passes 1 MiB stops reading until it falls
under 256 KiB. The kernel's PTY buffer then fills and the writing program blocks, which is how a
terminal is meant to push back. Typing, Control-C and other sessions are unaffected because only
that session's read source is paused. The descriptor is non-blocking, so a program that stops
reading its input cannot stall the host either.

## D-024 The Launchpad orbit is drawn on a canvas, ten steps a second (accepted, 13 Dec 2026, v0.1.1)

Measured on the development Mac with the Launchpad idle and frontmost: WebKit's GPU process at
82 % of a core and 313 MB. With the ring animation off: 0 % and 22 MB. The orbit was 1,242 SVG
dashes in eleven groups, each group rotating by CSS animation under a radial mask, so the whole
masked layer was composited again every frame. The same dashes, from the same seeded generator,
are now drawn on one canvas ten times a second (the motion is slow: the fastest ring turns once in
170 seconds), with the mask's fade worked out per dash. Pixel comparison against the SVG version in
Chromium at 1440×900: mean difference 0.07 of 255. The picture is the approved one (DESIGN.md);
only how it is painted changed. Stops when the window is inactive, hidden, or motion is reduced.

## D-025 CI on GitHub Actions, GitHub's own actions only (accepted, 13 Dec 2026, v0.1.1)

`.github/workflows/ci.yml` builds the app and its disk image, runs the Swift and interface tests
and the self-test (including the interface-crash run) on `macos-26`, and the interface tests plus
a browser harness on Linux. The workflow can read the repository and nothing else, and uses no
secrets. Only `actions/checkout`, `actions/setup-node` and `actions/upload-artifact` are used, at
their major-version tags. Pinning them to commit hashes is stricter and is listed as a hardening
step in RELEASE-READINESS.md. A hosted runner is a virtual Mac with a small screen and no GPU:
its results count for correctness on macOS, not for performance. With `--selftest --size` the
window keeps its size on a smaller screen, so the runner checks the same layout as a real Mac.

## D-026 The crash test ends the interface's process by its process id (accepted, 13 Dec 2026, v0.1.1)

There is no public way to end a web view's content process, and D-022 has to be tested on a real
Mac. With `--selftest --test-crash` only, the self-test reads the web view's
`_webProcessIdentifier` by name and sends that process `SIGKILL`, which is what a crash looks
like from outside. (WebKit's `_killWebContentProcess` was tried first: it worked on macOS 26 and
left the process running on macOS 27.2.) It is unreachable in normal use (the message is refused
without both flags), and if a future WebKit drops the property the test reports that it could not
run.

## D-027 Two modes, and each agent only in the modes its provider allows (accepted, 14 Dec 2026, v0.2)

An agent runs in **Native Mode** (its own unmodified terminal interface in a real terminal) or in
**Unified Mode** (Okkutsu draws the conversation and talks to the agent over the Agent Client
Protocol). Which modes an agent has is not a technical question only: PROVIDERS.md records what
each vendor's terms and documents allow, checked on 13 and 14 December 2026.

- Claude Code: Native Mode only. Anthropic allows a claude.ai subscription to be used in Claude
  Code itself, not through another product driving it; Okkutsu does not offer a Unified Mode for
  it, with an API key either, until that is checked and approved.
- Codex: Native Mode only. Its app-server sign-in "has never been permitted for commercial or
  hosted services".
- Grok Build: both. `grok agent stdio` is its documented Agent Client Protocol entry point.
- OpenCode: Native Mode only until it has been checked on a Mac.

The catalog (`app/config/agents.json`) says, for each agent and mode, what each of fifteen
capabilities is (yes, partly, no) with a sentence; the Switch shows exactly that, and offers a
control only where the catalog has a checked way to honour it. An agent is never driven by
typing into its terminal, and its screen is never read to guess its state.

## D-028 A Unified conversation is a second kind of session, on a sheet (accepted, 14 Dec 2026, v0.2)

DESIGN.md has tabs, sheets, pills and key caps, and no chat component. A Unified conversation is
drawn on the same sheet a terminal uses, in the same tab bar, with the same presence glyph, so a
workspace can mix both kinds and split them. The conversation lives in the host
(`UnifiedHost`, `UnifiedSession`), numbered change by change, so an interface that starts over
draws it again (as D-022 does for terminals). Model names and reasoning levels appear in the
composer and the Switch only, never in the top bar (DESIGN.md, "no model names in the chrome").

What an agent writes is untrusted: its Markdown is parsed into a small set of nodes created with
`createElement` and `textContent`; nothing it writes is ever set as HTML, links are spans that ask
the host to open an http or https address in the person's browser, and images in its text are not
loaded.

## D-029 Permission requests are answered in the conversation, only by the person (accepted, 14 Dec 2026, v0.2)

DESIGN.md rules out permission overlays. A request is an item in the conversation showing what
the agent wants and the agent's own answers, in its order and words. Nothing is preselected,
return in the composer does not answer it, no setting answers for the person, and the request
does not take the keyboard focus. The tab and Smart Focus say the agent needs you, as for a
terminal agent. Stopping the turn cancels open requests.

## D-030 The Switch is a panel; a running conversation has a smaller live picker (accepted, 14 Dec 2026, v0.2)

Choosing what to start (agent, mode, model, reasoning level) and changing a running
conversation's model are different operations, so they are different surfaces. The Switch
(`switch.open`, in the New session menu, the palette, the Launchpad's agent menu and Settings)
always starts a new session: the session in front stays open in its tab, because no supported
agent can be given another agent's session. The live picker, opened from the composer, sends the
agent `session/set_config_option` and shows what the agent answers, including levels that change
with the model. Where an agent cannot change model in a running session, the picker is not shown
and the composer's button opens the Switch.

Models come from the agent itself where it has a documented way to list them (Codex, Grok Build)
and from the catalog otherwise (Claude Code's short names), and the Switch says which. Where an
agent takes any model name, a typed name is offered as itself after a check that it can only be a
name. Favourites and the last choices are kept in the app's state file; "forget" in Settings
clears the last choices.

## D-031 A conversation brought back at launch stays asleep (accepted, 14 Dec 2026, v0.2)

Restoring workspaces never starts an agent (v0.1 rule: agents are not restarted on their own).
A Unified conversation comes back as its tab with one sentence and a button; pressing it starts
the agent and asks it to load the conversation by the agent's own id for it (`session/load`).
The agent's program is looked up when it is started, not when the tab is restored, so a restore
does not wait for the agents to be found, and an agent that has been removed says so in the tab.

## D-032 Project context is one small file per project, and git is never stored (accepted, 14 Dec 2026, v0.2)

Continuity needs somewhere to keep a project's notes, tasks, session list and handoffs. The
choice is a JSON file per project in `Application Support/Okkutsu/continuity/`, readable by the
person's account only, named by a hash of the project's path, read and written whole.

A project's record is a few kilobytes with fixed limits, so a database, an index or embeddings
would add moving parts and nothing else. The directive rules out a mandatory vector database,
cloud service or paid infrastructure; a file needs none of them and can be read, backed up and
deleted with ordinary tools.

What git says (branch, commit, changed files) is deliberately not in the file. It is read from
the repository each time it is shown or handed over. A stored copy would be wrong as soon as a
file was saved, and a handoff built on a stale copy would mislead the next agent.

The file is not kept inside the repository. It would then show up in `git status`, could be
committed by accident with the person's notes in it, and an agent could edit it. Details:
CONTINUITY.md.

## D-033 Git is only read, with the repository's own helper programs switched off (accepted, 14 Dec 2026, v0.2)

Okkutsu runs the person's `git` in folders it did not create, while agents may be writing and
committing there. Two things could go wrong: the read gets in an agent's way, or the read runs
code the repository chose.

So every call sets `GIT_OPTIONAL_LOCKS=0` (no lock, no index rewrite), passes
`-c core.fsmonitor=false -c core.hooksPath=/dev/null` (a repository's settings can name a
program for `git status` to run), ignores dirty submodules instead of walking into them, never
prompts, runs with a small fixed environment, and has a time and size limit. Only `rev-parse`
and `status` are used. A test makes a repository that names a program in `core.fsmonitor` and
checks it was not run and no lock was left.

`/usr/bin/git` on a Mac without developer tools opens Apple's install window. It is only run
when the tools are there, so opening a panel never produces that window.

Rejected: reading `.git` files directly (the format is git's business, and worktrees, packed
refs and sparse checkouts make it easy to get wrong), and a library such as libgit2 (a large
dependency for three read-only questions).

Amended after the security review of the same day. The first set of switches left ways for a
repository to have its own code run by a read, so four more were added:

- A file's filter program (`filter.<name>.clean`) is run by `git status` to see whether the
  file changed. Filters that only the repository names are switched off for the call, through
  `GIT_CONFIG_COUNT` in the environment and not `-c`, because a filter's name can hold an `=`.
  A filter the person set up for all their repositories (git-lfs) is theirs and stays. The
  reading says when a filter was left out, since a file can then be listed as changed when only
  its time changed. If git does not show that it took the settings, nothing is read.
- `safe.bareRepository=explicit`: a folder inside a repository laid out like a repository's own
  store, with settings of its own, is not used.
- A top folder is only taken when it holds the folder that was asked about (`core.worktree`
  can point anywhere).
- `GIT_ALLOW_PROTOCOL=none` and `GIT_NO_LAZY_FETCH=1`: a read never reaches a network or a
  helper program for one. Renames are not paired up (`--no-renames`), which would read file
  contents.

"Git gave no answer" (time limit, failure) is now told apart from "not a repository". With no
answer the project is not known, so nothing kept is shown, offered or recorded under a guess.

Amended in v0.3 (D-048), after the security review of Orchestration:

- The lines `git lfs install --local` writes into a repository's own settings are exactly the
  ones `git lfs install` writes for all repositories. They name no program of the
  repository's: they run the Git LFS the person installed, found on their own `PATH`. So they
  count as the person's own and stay on. Anything more than those exact words is the
  repository's own, and is switched off as before.
- Git LFS can itself be told, in a repository's settings, to run other programs
  (`lfs.extension.<name>.clean` and `.smudge`, a custom transfer program). Where a repository
  does that, Git LFS is switched off with the rest. The same settings among the person's own
  are theirs.
- Every call sets `GIT_LFS_SKIP_SMUDGE=1`: Git LFS downloads nothing. A file whose content
  would have to be fetched stays the small pointer file git itself holds.

## D-034 A handoff is a text the person approves, given as a first message (accepted, 14 Dec 2026, v0.2)

Moving from one provider's agent to another's sends project information to a different
company. The directive says this never happens silently, that a handoff is not the earlier
conversation, and that the receiving agent must look at the repository itself.

So a handoff is plain text, built on the Mac, shown whole on a sheet that first says where it
goes and who pays. Each part is marked as read by Okkutsu just now, the person's own notes, or
said by an agent and unchecked. Each part can be edited or switched off. Secrets are filtered
out before the person sees it and looked for again before it leaves. Nothing starts and nothing
is sent before the button is pressed, and the exact text is kept in the project's record.

It is delivered only through what each agent supports for a first message: the first prompt of
a Unified conversation, or the agent's own command-line argument in Native Mode. It is never
typed into an agent's terminal: Okkutsu sends no keystrokes to an agent (v0.1 rule), and typed
text could land in the wrong prompt. An agent with no such argument is not offered a handoff in
Native Mode.

Rejected: reading the agents' own session files to carry the conversation over (they are the
agents' private formats, and for a subscription sign-in that is not Okkutsu's to read), asking
the old agent to write a summary automatically (that sends a prompt on the person's behalf and
spends their quota), and a hidden system prompt (the person could not see what was sent).

Amended after the security review. The approved text is kept by the host and named by a token.
The interface never passes a handoff's text back: it passes the token, the host gives the text
once, to the agent it was prepared for, and only after the person's approval made it ready. So
nothing in the interface can have an agent started with words the person did not approve. Each
part of the sent text now says where it comes from in its title (read from the folder, written
by the person, said by an agent and unchecked), and a part the person changed says so. Names
and tasks are written on one line and file names with odd characters in quotes, so nothing
read from a folder or said by an agent can pass for a part of its own.

## D-035 A switch changes the workspace only after the new agent is ready (accepted, 14 Dec 2026, v0.2)

Switching used to mean: open a new tab and start the agent in it. If the agent then failed, the
person was left with a dead tab in place of their work. The directive lists fourteen steps and
says a failed switch must leave the original session and project as they were.

The new agent is therefore started as a held session: it exists in the host and has no tab.
It gets its tab and the focus only when it is known to be up (a Unified conversation answered
and took the message; a Native agent's program is in front or reporting, and still there a
moment later). If it fails, the held session is ended, and only that one, and the sheet says
why with the agent's own words. An expired sign-in offers the agent's own sign-in. The earlier
agent is never stopped by a switch.

A handoff does not leave from an agent that is working or waiting for an answer: the first
could still be writing files, and the second would leave a permission request behind. Okkutsu
does not answer or cancel it. The person finishes or stops the agent first.

The folder is fingerprinted when the sheet opens, when the button is pressed and after the new
agent is up. Files that changed in between are named. Nothing is copied or stashed to "protect"
uncommitted work: the safest thing to do with it is nothing.

Amended after the security review. "Delivered" was said too easily. A switch now ends in one of
six ways, each with its own words on the sheet and in the record: delivered (a conversation's
agent showed it took the message), started (an agent's own terminal was started with it as its
first message; Okkutsu cannot see whether the agent read it), unconfirmed (the message was
written to the agent and the person stopped waiting), unseen (the agent was started but never
showed), stopped (the person stopped the switch before anything left) and failed. The sheet
has a Stop button through the whole switch. Once the text has left, the new agent's session is
always kept as a tab, because it holds the person's project information.

## D-036 Two agents in one folder: warnings in v0.2, isolation in v0.3 (accepted, 14 Dec 2026, v0.2)

After a switch the earlier agent's session is still open, so two agents can now write in one
working folder. Real isolation is a git worktree per agent, which is v0.3's Orchestration and
changes where files live. Building half of it into v0.2 would be the wrong shape twice.

For v0.2 the rule is that it never happens unnoticed: a handoff waits for the earlier agent to
be at rest, the Switch says when another agent is at work in the folder, a message to a second
agent in a busy folder is held for a second return with the reason, and two agents working at
once in one folder are announced. Nothing is forbidden: the person may know the two are
touching different files.

## D-037 A first message travels in the session's environment, not on a command line (accepted, 14 Dec 2026, v0.2)

A Native Mode agent takes its first message as its last command-line argument, and every
session starts through the person's login shell, so the handoff text used to be quoted into a
command line for that shell. The review found that this trusted one quoting rule for every
shell. zsh, bash and sh read nothing inside single quotes, but fish reads a backslash there,
and a text ending in one could close the quote early. A handoff holds file names, an agent's
words and the person's notes, so that is a path from a file name to a command.

The text is now never on a command line a shell reads. It waits in the environment variable
`OKKUTSU_FIRST_MESSAGE` of the new session. What the shell reads is fixed:
`/bin/sh -c 'p=$OKKUTSU_FIRST_MESSAGE; unset OKKUTSU_FIRST_MESSAGE; exec "$0" "$@" "$p"'`
followed by the agent's program and its flags. `/bin/sh` takes the text from the variable,
removes the variable and starts the agent with the text as one argument. The fixed part holds
no quote and no backslash, so every supported shell reads it the same way. The shell that stays
open after the agent ends is started through `env -u`, so it does not carry the text either.

A first message is only passed through shells whose command line Okkutsu is sure how to write
(zsh, bash, sh, dash, ksh, fish). With any other login shell the agent is not offered a handoff
in its own terminal, and the Switch says so. A text that starts with a dash is not passed (the
agent would read it as an option); a handoff's opening line is fixed, so this only guards the
path. The agent's flags are still quoted for the shell that reads them, now by that shell's
own rule.

A test runs the real start through each shell the Mac has, with texts made of quotes,
backticks, `$( )`, backslashes, line ends and other scripts, and checks that the stand-in for
the agent got the text whole as one argument, that nothing in it ran, and that the variable was
gone from the agent's environment.

Rejected: writing the handoff to a file and telling the agent to read it (the agent's first
action would then depend on a file Okkutsu must clean up, and an `@file` argument means
different things to different agents), and typing it into the terminal (D-034).

## D-038 A picture is opened in a web view of its own, and the host writes what is used (accepted, 14 Dec 2026, v0.2; amended the same day after review)

Okkutsu Vision takes pictures from the clipboard, from files dropped on the window and from a
file panel. Opening a picture means running a decoder over bytes that came from anywhere (a
web page's image, a file someone sent), and decoders are where malformed files do their damage.
So the question was where that happens.

- In the host: a decoder fault would be a fault in the process that owns every terminal and
  file. Refused.
- In the interface's web view: WebKit keeps that process in its sandbox, but the interface can
  type into every terminal, so a picture that takes over that process has a keyboard. Refused.
- A helper program of Okkutsu's own with its own sandbox: right in principle, and a new
  signed program, a profile and a protocol to maintain for one function.
- A third web view with nothing in it: chosen.

**The helper** (`ImageWorker.swift`) is a WKWebView that is in no window, keeps no data
(`nonPersistent`), has no message handler in any world, and shows one empty page that may load
nothing (`default-src 'none'`). Every navigation except to an `about:` address is cancelled.
One function is handed to it with each picture (`web/js/imagework.js`). It decodes the bytes,
draws them on a canvas no larger than 3072 px on its longer side, and gives back the canvas's
pixels: a width, a height and that many red, green, blue and alpha bytes. Nothing else comes
back, and no file the helper could make is ever used.

**The host writes the picture** (`PictureEncoder`). It checks that the size is within the
bounds and that there are exactly that many pixels, then writes a PNG from them with the
system's encoder; a JPEG on white when the PNG would weigh more than 3.75 MB; and a smaller
picture when even that is too much. The preview is written the same way. So every picture
file the interface shows, a terminal's agent reads or a conversation's agent is sent was
written by the host from plain pixels. The first version let the helper write the PNG and
only checked its first bytes; the review pointed out that a helper taken over by a bad
picture could then hand the same bad bytes on to the interface, which would decode them in
the process that types into terminals. Now the most a taken-over helper can choose is the
colour of each pixel.

Rules around it:

- One picture at a time. A picture that takes more than 30 seconds, a page that does not load
  in 10, or a helper process that ends: the picture is refused and the web view thrown away.
- The web view is let go when a giving is done, so a later picture does not meet a process an
  earlier picture has been through.
- What kind a file is, is told from its first bytes, never from its name or a declared type.
  SVG and PDF are not opened as pictures: both are documents that can ask for other files.
- A PNG, JPEG or GIF that says in its header that it has more than 100 million pixels is not
  opened: a file of a megabyte can claim to be gigabytes of pixels. Kinds whose header is
  not read this way (WebP, HEIC, TIFF, BMP, AVIF) are left to the helper, which is the one
  that pays.
- Checking and writing happen off the main thread: a paste never holds up typing.

What this buys besides containment: location, device and other notes inside a photograph do
not go on, because only pixels do. Kinds an agent may not read (HEIC, TIFF, BMP, AVIF, WebP,
GIF) arrive as PNG or JPEG. A moving GIF arrives as its first picture. A photograph is turned
the way it says it should be seen.

Bounds, Okkutsu's own (`Pictures`): longest side 3072 px, at most 3.75 MB as sent, a preview
of at most 256 px, a source of at most 40 MB, at most 8 pictures waiting for a message, at
most 24 kept as files for one session, at most 16 being opened at once.

What this does not do. A helper process that a picture took over is still inside WebKit's
sandbox, with WebKit's network process beside it. It holds the picture it was given and
nothing of Okkutsu's, and it cannot reach the bridge, a terminal or a file. "May load nothing"
is the page's own policy, kept by that same process; so the helper's data store is also given
a proxy that is not there with no other way out, which WebKit's network process applies. That
second measure was written without a Mac to try it on and its effect is unverified. The
picture could in principle be sent out by a taken-over helper if both fail.

Rejected: ImageIO decoding in the host (above), the interface's own canvas (above), passing
the original bytes on unopened (an agent's decoder would then be the first to meet them, and
metadata would travel with them), and checking the structure of a PNG the helper wrote (it
depends on what WebKit's encoder happens to write, and the compressed pixel data would still
be the helper's).

## D-039 A picture goes with a message, or becomes a private file and its path (accepted, 14 Dec 2026, v0.2; amended the same day after review)

Three kinds of session can be given a picture, and each gets what it can really take:

| Who | What happens | What Okkutsu says |
|---|---|---|
| A Unified conversation whose agent says it takes images (`promptCapabilities.image`) | The picture waits in the host's memory and is sent with the person's next message as an image block, the protocol's own way | A preview above the message box. On the sent message: "Sending…", then "<agent> received the image." once the agent took the turn, or "Not sent." if it did not |
| A Unified conversation whose agent takes no images | The picture is saved to a private file (D-040) and the file's plain path is put in the message box | A note naming the agent: it does not take images in a conversation, the path is in the message instead |
| A terminal (any program, any Native Mode agent) | The picture is saved to a private file and its path is pasted as text, escaped the way Terminal escapes a dropped file | A strip above the terminal: "Saved to a private file. Its path is in the terminal for you to send." |

For a terminal Okkutsu never says "attached". It cannot see what the program does with a path,
and the person still has to press Return. The agents that read image paths (Claude Code and
Grok Build document it) then show their own `[Image #1]` mark, which is the agent's
confirmation, not Okkutsu's. Claude Code's own Control-V, which reads the clipboard itself,
is untouched and is named in its capability note.

**What is redrawn, and the one thing that is not.** A pasted picture, a picture chosen with
"Attach an image", and a picture file given to a conversation all go through the helper and
come out as the host's own PNG or JPEG (D-038). The exception is a file dropped on a
terminal, or pasted there after being copied in the Finder: its own path is typed, as
Terminal does, whatever kind of file it is, and nothing is opened or copied. That is what a
person dragging a file onto a terminal expects, and it works for files that are not pictures.
When such a file is a picture, the strip says the path is the file's own and that it was not
redrawn, because the agent will then read the original, with whatever notes it carries.

**Paste.** The clipboard is asked once, in the host, when the person pastes (the Paste menu
item, `⌘V`), and never otherwise. Files win over text; they count as files only when the
clipboard itself lists them as files, as the Finder does, not when a web page offered a link
to one. Text wins over a picture (cells copied from a spreadsheet come with both, and the
text is what was meant). A picture wins when there is no text, or when the text is exactly
the picture's address (a picture copied in a browser). Text paste is unchanged. The interface
is told only the kind of thing on offer; if a session has the keyboard it answers with that
session, and only then are the picture's bytes read from the clipboard. With an overlay open
or a text field of Okkutsu's own in focus, a picture is not taken. When the keyboard is in
the Stage, or in a system panel, cut, copy, paste and select all go there, as in any app,
and not to a session.

**Drop.** The web view's own drop handling tells the page that files were dropped and where.
Their paths stay in the host (`InterfaceWebView.takeDrop`, once, within five seconds) and go
to the session under the pointer. The Stage takes no file drops at all: a file that lands on
a site's page would be handed to that site. **Choose.** "Attach an image" in the palette, the
Edit menu and the conversation's message box opens the system's file panel (DESIGN.md
section 17 gave attachments a place as a palette command).

**A picture takes a moment to open**, and the person may have moved on by the time it
arrives. What it brings goes to the session it was asked for, and the keyboard is brought
there only if that session still has it: never out of another session or a panel. The review
found that the first version did move it, so the next words typed, and a Return, could go to
a message box the person was not looking at.

The interface names pictures by ids the host made. It cannot name a file to the host: the
files the host can be made to read are only those the person dropped, chose in the file
panel, or had on the clipboard at the paste. It is given previews, the text to put where the
person types (for a saved picture, its path), and one full picture when the person asks to
look at it. `unified.prompt` takes ids, and each must be waiting for that very conversation.

"Received" is only said when the agent took the turn: its own work on it (words, a thought,
a tool call, a plan, a permission request) or its answer. A report that says nothing about
the message, such as usage, does not count. A message that could not be handed to the agent
at all stays in the box with its pictures. One the agent refused is marked "Not sent." with
its previews; the pictures are no longer held then, so sending again means giving them
again. If the agent stops before any of that, the message says that whether it was taken is
not known.

A model that cannot see pictures behind an agent that says it takes them is not something the
protocol reports. What the agent answers is shown as it is.

Rejected: typing an agent's own paste key into its terminal (Okkutsu never sends keystrokes on
the person's behalf, AGENTS.md); putting anything on the system clipboard; start-up flags such
as `codex --image` (they exist only for a first prompt, and a running session cannot be given
one); inline-image escape sequences or base64 in a paste (picture bytes in a terminal, which
the directive forbids and no agent documents).

## D-040 Picture files live in a private folder for one run, and are swept up (accepted, 14 Dec 2026, v0.2)

A picture for a terminal has to be a file the agent can read, so it cannot stay in memory.

- **Where.** `okkutsu-images/run-<random>/image-<n>.png|jpg` in the person's own temporary
  folder (`FileManager.temporaryDirectory`, which macOS already keeps per user). The folders are
  0700 and the files 0600. The base folder must be a real folder of the person's own: a link or
  anything else in its place means nothing is saved, and the person is told the picture could
  not be saved.
- **How.** Each file is made new (`O_EXCL`, `O_NOFOLLOW`), so nothing is ever written through a
  link or over a file. Only PNG and JPEG the host wrote itself are saved. Names are Okkutsu's
  own, never the source file's.
- **How long.** A file is removed when the person removes the picture (from the strip, or
  from the conversation's box, where it stays after its path was sent), when its session ends,
  and when Okkutsu quits (the whole folder). A picture that waits in memory for a conversation
  is dropped when it is sent, removed, or its conversation ends. At most 24 are kept for one
  session.
- **Never read back.** Once written, a file is the agent's to read. Okkutsu shows the person
  the picture from the bytes it wrote and still holds, not from the file: anything could have
  been put in the file's place since.
- **After a crash.** A run holds a lock on its folder for as long as it lives (`O_EXLOCK` on a
  `.lock` file, closed in every program Okkutsu starts). At launch, folders whose lock nobody
  holds are removed; a folder another Okkutsu has open is left alone, and so is one without a
  lock that is less than a minute old (it may be being made). Links are never followed. After
  a forced quit or a power loss the files stay until that next launch.
- **What is not promised.** A file exists until it is removed, and any program of the same
  user can read it, or list the folder and find the others, as with every temporary file. An
  agent that was given the path may have read the picture already; removing the file does not
  take that back, and the strip says only that the file was removed.

Rejected: the Caches or Application Support folders (they are backed up or kept; a picture for
one prompt should not be), names taken from the source file (they can carry characters a
terminal reads as keys, and they tell an agent more than the person chose to), and keeping
files until the next launch so an agent can read them later (the person can drop the file
itself for that).

## D-041 The Stage lists nine sites, and marks as tested only what was tested on a Mac (accepted, 14 Dec 2026, v0.2)

The Stage is a web view that opens the sites themselves, the way a browser does. That is the
supported way to use every one of them: no private feed is read by Okkutsu, nothing is scraped,
and what a site shows a signed-out or signed-in visitor is the site's own decision.

- **The list** (`app/config/platforms.json`): YouTube, YouTube Shorts, Instagram, Instagram
  Reels, TikTok, Twitch, X, Reddit, Spotify. Any other address opens with "Open a link". A
  platform is found by host; one that names paths (Shorts, Reels) is the page's platform only
  on those paths (`Platforms.match`). The list in Settings and the ids the settings accept come
  from the same file, and a test keeps them the same.
- **Tested flags.** Each platform carries `playback`, `pause`, `mute` and `signedIn`. Only
  YouTube's watch page has been tested on a Mac (TESTING.md, FEASIBILITY.md), so only YouTube
  shows Okkutsu's own pause and mute, and only there does Smart Focus pause or mute. Everywhere
  else the Stage says "use the site's own controls" and Smart Focus only notifies. WebKit's
  pause and suspend calls work on any page's media elements in principle; what a site's own
  player does afterwards (starts again, puts the sound back) is only known by trying, so a flag
  is turned on by hand from a recorded run (`--test-sites`), never assumed. A test fails if a
  flag is on without its record being added to that test.
- **Signing in.** The person signs in on the site's own page, inside the Stage. Okkutsu shows
  no sign-in fields of its own and keeps no passwords. The web view says what it is: its user
  agent is WebKit's own for an app, and it is not changed to look like Safari, because that is
  how a site that refuses embedded sign-in (Google does, since 2021) would be got round.
  Where Google refuses, the Stage says so and offers what Google itself points to: the
  person's browser.
- **Sound that needs a licence.** Spotify's web player plays through the browser's protected
  media path. Whether WebKit gives that to a web view inside an app on this macOS is not known
  (an open WebKit report says it does not on Mac Catalyst) and will be recorded on the Mac. If
  it does not play, it does not play: nothing is done to make it, and the way out is the
  browser or Spotify's own app.

Rejected: showing pause and mute everywhere because WebKit's calls exist (a control that a
site's player undoes is a control that does not work); official embeds (an embed opened on its
own renders nothing for YouTube, FEASIBILITY.md, and none of them carries a signed-in feed);
reading a site's feed through its API or by scraping to draw Okkutsu's own list (not ours to
read, and against most of their terms).

## D-042 A Stage profile is a website data store of its own (accepted, 14 Dec 2026, v0.2)

Two accounts of one site cannot be signed in at once in one cookie jar. WebKit's documented
answer since macOS 14 is a persistent data store per identifier
(`WKWebsiteDataStore(forIdentifier:)`, with `remove(forIdentifier:)` and
`fetchAllDataStoreIdentifiers`), the calls WebKit published for building browser profiles.

- **What a profile is.** A name the person gave and a UUID. The UUID names the store; the name
  and the UUID are kept in `state.json`. "Main" is always there, cannot be removed, and uses the
  store the Stage always had, so nobody loses a sign-in by updating. Six at most.
- **Names.** One line, 1 to 32 characters, nothing that is read but not seen, shows as
  nothing or only turns the text around, and no two the same when case is ignored. They are
  the person's text and are shown as text. (Two names can still look alike, with look-alike
  letters of different alphabets. The names are the person's own, so that fools nobody else.)
- **Switching.** A web view keeps the store it was made with, so another profile is another web
  view. The old one is closed first (it stops loading and playing, its message handler and
  script are taken out, Smart Focus lets go of it). The new one opens the front page of the
  site that was showing, never the same address: an address can carry a sign-in in progress or
  a page private to the other account. It starts paused unless something was playing.
- **Removing.** The profile leaves the list, the Stage goes back to Main if it was in use, the
  store's data is removed, and then the store itself. WebKit refuses to remove a store that
  something still uses; such a store is emptied once more, stays on a list in `state.json`,
  and is tried again at each launch. Settings says when the emptied store is still on the
  Mac, instead of calling it removed. Only stores on that list are removed, never one a
  profile on the list uses and never Main's, and that is checked again before each removal:
  a damaged `state.json` cannot make Okkutsu delete the sign-ins of Main or of a profile on
  the list (D-045 has what else a stored file is not trusted with).
- **Signing out.** "Sign out" on a profile removes that store's cookies and storage. When the
  profile is the one in use, the Stage's web view is closed first and the next one opens the
  site's front page, paused (D-045). "Clear Stage website data" in Privacy does it for every
  profile and keeps the profiles; it also empties and removes what is left on the Mac of
  profiles that were removed.
- **What a profile is not.** It is not a way round a site's rules about accounts, it shares
  nothing with the person's browser in either direction, and the terminal side cannot see it.
  A self-test run keeps Main in memory and makes its extra profile under one identifier of the
  tests' own, which it empties first and removes again, so a test never touches the person's
  own sign-ins and can leave at most one empty store behind.

Rejected: importing a browser's cookies or its signed-in session (it is taking credentials the
person gave to another program); one web view per profile kept alive in the background (several
sites playing unseen, and several times the memory); a profile per platform chosen
automatically (the person cannot tell which account a page will open in).

## D-043 The Stage opens no windows, and a page opened in the browser is outside Okkutsu (accepted, 14 Dec 2026, v0.2)

- **Windows a page asks for.** A link that wants a new window opens in the Stage itself, as
  before. A window a page opens by script after a click (most "Continue with…" sign-in
  buttons) is not opened: it would be a second web view for remote content, with the opener
  talking to it, for sign-ins that the largest provider refuses in an embedded view anyway.
  Until v0.2 such a button simply did nothing. Now the Stage says that the page asked for a
  window and got none, and gives the two ways that work: the site's own email or phone form
  in the Stage, or the person's browser.
- **The browser.** "Open in your browser" hands the address to the default browser and pauses
  the Stage's copy so the two do not play over each other (also later, when Smart Focus lets
  go of a copy it was holding). It is offered only where the page is a web address, and the
  Stage says the page is open there only once macOS took it. From then on the Stage says that
  the page is also open in the browser and that what plays there is outside Okkutsu: it cannot
  be paused or muted from here, Smart Focus cannot quiet it, and signing in there does not
  sign the Stage in. Okkutsu has no control in the browser and shows none (the "Playing in
  Chrome" idea of the design needs a browser extension; it is not built, so it is not shown).
- **Where the notes go.** A note about the page takes its room from the media, in the Stage's
  own column, so the site's page can never be drawn over it or pass for it. A floating Stage
  has no column: its bar says the note in two or three words beside the site's name, and the
  main window says it in full, once, when it starts to apply.

Rejected: a small sign-in window made from the page's request (more remote surface for little
gain; to be looked at again if a site people use offers no other way to sign in), and a
"sign in with your browser" that carries the session back into the Stage (there is no
supported way to do that; it would mean taking the browser's cookies).

## D-044 The acceptance run plays the person, with the real agents, and says what it pressed (accepted, 14 Dec 2026, v0.2)

- **Why it exists.** v0.2 is not done because a stand-in agent passes. Its gate is a real task
  moved between two real agents on a real Mac (RELEASE-READINESS.md). `scripts/acceptance.sh`
  runs that gate with the app's own controls, so it can be repeated and its result read.
- **What it may do that nothing else may.** The self-test answers the stand-in agent's
  questions and never a real agent's. The acceptance run alone goes further, in a throwaway
  git repository it made itself: it sends real messages to Grok Build and Claude Code (a
  little of the owner's plans with them is used), it approves its own handoff, it presses the
  agent's own "allow once" at a request in a conversation, and it chooses the plain "yes" at
  Claude Code's question about trusting that folder and at its questions about editing the
  repository's two files. It answers nothing whose files are outside the repository, and
  nothing that is not about an edit: such a request is left unanswered and the turn is
  stopped. Every answer it gave is listed in the results (`accept_log`).
- **How it chooses "yes" (amended 14 Dec 2026, after the first try on the Mac).** The run
  used to press Return where it read "1. Yes". Claude Code 2.1.346 asks about trusting a
  folder without numbers and with "No, exit" first, so that would have pressed nothing, or
  with a looser match the wrong answer. It now reads the lines of choice and the agent's own
  pointer off the screen, moves the pointer with the arrow keys, and presses Return only when
  the pointer is seen on a line that begins with "Yes" and allows no more than was asked
  (never "all edits", "always", "for this session" or "do not ask again"). If it cannot get
  there, it presses nothing. The reading is in `app/web/js/selftest-answers.js` and has unit
  tests, because it presses real keys in a real agent.
- **What it allows in a conversation, and that it may say no (amended 14 Dec 2026, with the
  run for v0.3).** The rule above said "nothing that is not about an edit", but the code went
  by the files a request named and not by its kind, so a request to run `node test.js` would
  have been allowed for naming a file of the repository. The rule is now one function with
  tests of its own (`requestAnswer` in `app/web/js/selftest-answers.js`): a request for a
  command, a web page, deleting or moving is never allowed, whatever it names; any other is
  allowed only when every file it names is inside the folder the agent works in (a path that
  climbs out with `..`, or starts at `~`, is outside), or, where the agent names no file by
  its path, when its words name one of the run's own files. What is not allowed is no longer
  only left unanswered: the run presses the agent's own "reject once", as a person who had
  said "run no command" would, so the agent can go on without it. After five of those in one
  conversation, or where the agent offers no such answer, the request is left unanswered and
  the turn is stopped as before. Saying no lets an agent do nothing it could not do already,
  and each one is written in `accept_log` like every other answer. To tell the answers apart,
  each button of a request now carries the protocol's own word for its kind (`data-kind`);
  nothing reads it but the run.
- **The run for v0.3 (`scripts/acceptance.sh run`, TESTING.md A-9).** The same rules, for a
  run of two tasks. It also plays the person where a run asks for one: it switches on, in the
  Agents panel, that runs may start Claude Code and Grok Build (kept in memory, for that
  launch only), writes the two tasks, reads and sends each brief from its sheet without
  choosing "do not ask again", stages the work, and cleans up after itself, where it chooses
  "Remove anyway" at Okkutsu's own question about files git ignores in the working copy. An
  agent's question is answered only about that task's own working copy: Claude Code's
  question about trusting it, its questions about writing the two files or its own report,
  and a request in Grok Build's conversation by the rule above. A question of Claude Code's
  that is not one of those is left on its screen; after a minute the run stops there and
  says so. If Okkutsu asks before deleting the branch (it holds more than was staged), the
  run answers nothing and writes the question down. The working copies of this run are made
  beside its throwaway repository and not under the app's results folder, because a real
  agent reads the instruction files of the folders above the one it works in, and those
  would be Okkutsu's own.
- **What does not change.** The app itself still answers no agent's question, starts no agent
  with a permission mode of Okkutsu's choosing, and writes no agent's configuration. The run
  uses the same buttons and keys a person has, and the code for it is only reached with
  `--selftest --test-acceptance` or `--selftest --test-acceptance-run`.
- **Money.** The run sends nothing if either agent is signed out, or would be billed as API
  usage (a billing variable in the environment, or a sign-in by key).
- **Failures on purpose, with the real program.** The agent's own process is ended as it
  starts (a hook that exists only in the self-test), and Grok Build is started once with an
  empty home folder of the run's own, where it has no sign-in. The owner's sign-in is not
  touched, read or moved.
- **The picture.** A real `⌘V` needs the owner's clipboard, which a test must not take. The
  run takes a picture of its own window, puts the file's bytes on a pasteboard of its own and
  pastes from that, through the same code as any paste. The code the agent is asked to read is
  printed only on that screen, so a right answer means the picture was seen. A screenshot from
  the real clipboard stays on the by-hand list (TESTING.md A-4).
- **The picture is a real one, and what counts as reading it (amended 14 Dec 2026, after the
  third try on the Mac).** The run's pictures have one pixel to a point, half of what a
  screenshot on that Mac holds; the one it sent showed the code in letters 11 pixels tall,
  and Grok Build answered `OKXRPAE9` for `OKKRPAE9`. Two changes. The picture that is sent
  is now taken with every pixel the display has for the window (`test.snap` with `real`),
  because that is what a person's screenshot is; the self-test checks on every run that such
  a picture has those pixels, is drawn all over and is taken in at its size. (The first
  version of it had the right size and the window in one corner, one pixel to a point. The
  development Mac's round caught that by looking at the picture before any agent was sent
  one, and the acceptance run now sends no picture that is not drawn all over.) And the question the check answers
  is whether the picture itself reached the agent and was read, not how well a model reads
  small letters: the code is eight characters, five of them random and in no text the agent
  is given, and it counts as read when the answer holds it, or holds it with one character
  taken for another (`codeRead` in `app/web/js/selftest-answers.js`, with tests; nobody
  guesses four random characters of five in their places). Which of the two it was is
  written in the results (`accept_grok_reading`), and a report says so. The third try's
  result is not changed by this: it stays 55 of 58.

Rejected: starting Claude Code with a flag or a settings file that allows edits without
asking (that would be Okkutsu choosing an agent's permissions, which it never does, and it
would hide the very prompts the run should show working), and calling the gate passed from
the stand-in agent's run.


## D-045 The Stage names the page that has arrived, and lets a page go for good (accepted, 14 Dec 2026, v0.2)

The Stage's part of v0.2 had an independent security review before its acceptance run. It
found no way from a page to the terminal side and no mixing of profiles' stores. It did find
places where the Stage could say something untrue about a page, or leave a page more room
than it should have. This is what was decided about each.

- **The site's name.** WebKit's `url` names a page as soon as any load starts, also one the
  page itself started and that never arrives. A page could so show another site's name over
  its own content. The Stage now keeps the address of the page that has arrived, and names
  that one while a load the page started is on its way. A load the person asked for (a
  platform, a pasted link, a restored page) is named at once. A link that asked for a window
  and is opened in the Stage instead counts as the page's.
- **Whose name.** A platform's name and its tested controls go only to its own hosts over
  https on the usual port. Every other page is named by its host (with its port, and with
  `http://` when it is not https), cut at the front when long: the end of an address says
  whose site it is. The label is the host's word and never the page's. The artist a page
  names for its media comes after the site's name, not in its place, and the floating
  window's bar leads with the site and the profile.
- **What a page may be.** The page itself is a web address or the empty page. Only frames
  inside it may be `about:`, `blob:` or `data:`. So there is always a site to name.
- **Letting go.** A web view that is let go (another profile, a sign-out) keeps a delegate
  that refuses every load but the empty page, every window and every capture. With no
  delegate WebKit decides for itself, and it hands an address it cannot load to macOS to open
  in another app. The still picture taken for an open panel is made by the page's own
  process; it is waited for 0.3 s and no longer, and the interface drops a picture when the
  Stage gets another web view.
- **Signing out.** The Stage's web view is closed before a profile in use is emptied, and the
  next one opens the site's front page, paused. The page that was open is not loaded again:
  left open it could write back what was being removed, and the pages behind it would still
  show the account.
- **What a stored file is trusted with.** A profile's id is "main" or a UUID that is neither
  Main's store nor one of the two values WebKit takes for no store (given one, WebKit stops
  the app). A `state.json` that cannot be read is moved aside, not written over, so the
  profiles in it are not lost for good. "Clear Stage website data" also empties and removes
  stores WebKit holds for Okkutsu that no profile uses: that is the only time a store that is
  not on Okkutsu's own list is removed, and the person asked for it.
- **What a page reports.** Only the known fields, each of the kind expected, texts as one
  line of at most 300 characters with nothing unseen in them, passed on at most ten times a
  second.
- **Held loads.** A restored page is told to stay paused when its own load arrives, not after
  a fixed wait. A play within a second of the person's own click or key in the page is theirs
  and is not undone.
- **The Stage's address.** It is kept with the profile it was open in and opened again only
  there.

Known limits, kept: a page whose web view was let go can stay alive in its own process for a
moment, with nowhere to go; a page that keeps its process busy leaves the Stage's place empty
under an open panel instead of a picture; at its smallest width the floating window's bar can
cut a long address at its end (the whole text is in its tooltip); whether WebKit offers a
page in the Stage screen sharing at all is not known yet and is recorded by the self-test.

Rejected: reloading the open page after a sign-out (the old behaviour); removing every store
no profile uses at launch (after a lost list that would delete sign-ins nobody asked to
delete); a second label line or a native note strip in the floating window (more interface
than the notes need, and none of it could be looked at before this version's Mac run).

## D-046: Orbital Motion, one motion system with four rules (v0.2.1)

Decided 14 December 2026. The owner asked for the motion to be made much better, with Google
Antigravity's atmosphere as the reference and Zero Gravity kept as approved: no redesign, no
large animation framework, reduced motion respected, nothing at the cost of the terminal.
DESIGN.md 12 is extended accordingly; this is the record of how, and of what was turned down.

- **No framework.** About a hundred lines of helpers (`app/web/js/motion.js`), CSS keyframes,
  and the orbit's own canvas code. The interface draws its bar, tabs, Launchpad and Stage
  column again from nothing on every change, so an element cannot know by itself that it is
  new or that it changed: `mark` remembers what was last drawn under a key and gives a later
  drawing a negative delay, so an animation carries on instead of starting over.
- **What leaves, leaves the page first.** A closed panel still has its buttons and their
  handlers. It is moved at once into a closed shadow tree of its own, inert and hidden from
  assistive technology, with a copy of the style sheet, and fades there. Nothing in the page
  can find it, focus it or press it, and code that asks "is a panel open?" gets the true
  answer. The alternative, fading it in place with `pointer-events: none`, leaves it
  reachable by keyboard and by every `querySelector` in the interface, on the one kind of
  element (permission and handoff dialogs) where a late press must never count.
- **Terminal text does not move, and that was tested.** A sheet eases its width and height
  only. The first version eased `left` and `top` too, faded new sheets and gave every sheet a
  background transition; an independent review measured terminal text travelling 592 px with
  the Stage on the left, and fading. All three were removed: a sheet whose corner moves goes
  there at once, a new sheet is uncovered by a clip from its corner, and nothing behind
  terminal text is in transition. A conversation is not eased at all: it would wrap its text
  again on every frame (measured: frames of up to 48 ms with 1,200 items).
- **The orbit answers, and is calm otherwise.** Ten drawings a second left alone, as since
  v0.1.1; with the display only while the pointer is felt, an agent holds the dashes, a
  ripple runs, or the Launchpad comes or goes, and back to ten within about two seconds. A
  second random sequence drives everything new, so the approved still picture and its dash
  counts are unchanged. Its canvas was cut to the orbit's own box, about two fifths of the
  window, which is what a drawing costs to put on screen.
- **The Stage's own view only fades.** It is a native view above the interface. It is never
  moved or resized in steps (the page inside would lay out again each frame, and its place is
  part of what the security review of the Stage looked at); a view that leaves is gone at
  once, by the same path as before. One that arrives fades in where it lands.
- **The host is given the places things come to stand**, not where they are drawn while they
  arrive: the regions of the bar's controls, which decide between a click and a window drag,
  are measured without the arriving tab's scale.
- **Low Power Mode** keeps the orbit calm. The transitions stay: each is short and happens once.
- **Measured, every run.** The self-test reads the processor time of the app's own process
  and of the two of WebKit's that draw the interface (`test.load`, only in a self-test run,
  only those three), counts the orbit's drawings and the display's frames, and times keys
  typed while the layout eases against the same change as a cut.

Rejected: a physics simulation for the dashes (each dash is a closed formula of time and of
at most three things acting on it, so a frame can be skipped or drawn at any rate without
drift); drawing the orbit at the display's rate all the time (v0.1 did: 86 percent of a core
idle); a paint worklet as the reference site uses (not available in WebKit); moving the
Stage's native view in step with the layout; fading terminal sheets; animating the terminal's
colours on a change of appearance.

## D-047 A run is written by the person, and its rules are plain functions (accepted, 14 Dec 2026, v0.3)

Several agents on one project could be organised by a planner that reads the task and decides
who does what. Okkutsu does not do that. A run is a list of tasks the person wrote, each
given to an agent they chose, with the order written as "starts after". Okkutsu starts each
task when what it needs is done, and nothing else: it picks no agent, splits no task, and
writes no task of its own. "Plan, build, test, review" is offered as a starting list the
person edits, not as a way of working that is imposed.

- **Why.** The owner's brief asks for predictable, explicitly configured workflows over
  expensive and opaque reasoning, and for no agent to be started merely because it is there.
  A scheduler whose every step can be read off the task list is also one whose mistakes can
  be found.
- **The rules are data and plain functions** (`app/web/js/orchmodel.js`): `apply(run, event)`
  gives the run after something happened, `schedule(run)` says which tasks may start. No
  host, no page, no clock inside them, so every rule has a unit test and a run can be kept,
  read back and continued.
- **One run per project, twelve tasks at most.** More would be a dashboard, which the brief
  rules out.
- **A role is wording and defaults.** Plan, build, test, review, repair, verify: each sets
  whether the task may change files and how its brief opens. Nothing else hangs on it,
  except that only a review can send another task back, and a task has one review.
- **No model is said to be best for a role.** The Switch's own list of what is installed and
  what each agent offers is shown, and the person chooses.

Rejected: a planner agent that writes the task list (its output would be instructions for
other agents written by an agent, the thing D-049 exists to prevent); automatic assignment by
"capability" (it would need claims about models that nobody measured); starting the next
agent the moment one stops, without the checks of D-050.

## D-048 Working copies are git worktrees, and one small part of the host may write with git (accepted, 14 Dec 2026, v0.3; amended the same day after review)

Agents that write must be kept out of each other's files, and out of the person's. A git
worktree does that with what the person already has: a second folder on a branch of its own,
sharing the repository's history. So a task that may change files works in
`~/.okkutsu/worktrees/<project>-<id>/<run>-<task>` on `okkutsu/<run>/<task>`, made from the
commit the person's folder is on.

Until v0.3 Okkutsu only read git (D-033). Making worktrees, committing in them and staging
their changes are writes, so they live in one place, `GitWork`, that was reviewed on its own
and holds everything git is ever asked to change:

- **Only what is Okkutsu's.** Branches named `okkutsu/<run>/<task>`, folders under its own
  place. Every name is made by Okkutsu; none is taken from an agent or the interface. A
  commit is named by its id, and a branch by its full name, so a tag that reads the same
  changes nothing.
- **An attempt's work is committed by Okkutsu to the copy's branch**, before and after the
  attempt, unsigned and with hooks off, so what one attempt changed can be told from what was
  there. Refused when the copy is on another branch, or its settings point git at another
  folder.
- **Bringing work in is not a merge.** The first version ran `git merge --squash`. The
  security review showed that a merge obeys settings any agent can write into the repository
  it shares with the person (`merge.autoStash`, `branch.<name>.mergeOptions`, a program named
  to verify signatures), and that an ignored file in the person's folder is replaced without
  a word. Now git works out the merged tree in its object store (`git merge-tree
  --write-tree`, both commits by id), the person is shown what that tree changes, and that
  same tree is put into their folder with `git read-tree -m -u`, which reads none of those
  settings and makes no commit. It is worked out again when they press the button and must
  come out the same. Files in the way that git would not protect are looked for first.
- **A conflict is the person's.** Named, never resolved, nothing brought in.
- **No program a repository names is run.** Hooks are off for every call (D-033). A merge
  program (`merge.<name>.driver`) cannot be switched off without making the merge wrong, so a
  repository that has one is not merged by Okkutsu, and the person is given the line to run.
  A filter program cannot be switched off for a commit without risking that a file goes into
  git unfiltered (unencrypted, say), so a repository that names one gets no working copies at
  all, and a run there works as in a folder without git. Git LFS: see the amendment to D-033.
- **Removing loses nothing unasked.** Uncommitted work goes on the copy's branch first; what
  git ignores is counted and asked about; `git worktree remove` is never forced and is given
  one folder, which must be one git lists for this repository under Okkutsu's place and not a
  link. A branch is deleted unasked only when it holds no change or its changes are still in
  the person's folder as staged.

Rejected: copying the folder (slow, doubles the disk, and loses git's own account of what
changed); a container or a sandbox per agent (Okkutsu does not sandbox agents, D-029; that
is the agent's and its provider's job); `git stash` or a temporary index to "protect" the
person's changes (touching their work to protect it is how it gets lost); `git worktree
prune` to forget a missing copy (it forgets every missing worktree, the person's own on an
unplugged disk included); `git apply` of a diff (no three-way merge, and it fails on what a
merge handles); committing for the person.

## D-049 A brief is built by the host; a report is an agent's words, and two of them are read (accepted, 14 Dec 2026, v0.3; amended the same day after review)

What one agent says must not become what the next agent is told to do, and must not become
what Okkutsu does.

- **The brief** is put together by the host from the task as the person wrote it, from git
  and from the measured test result. It is kept under a token; the interface can ask for it,
  show it and ask for it to be sent, and nothing else (D-034, D-037). Each part says where
  it comes from: from the person, read by Okkutsu, or said by an agent and checked by nobody.
- **The report** is a file the agent writes when it stops. Okkutsu reads two words from it:
  `STATUS: finished | blocked` and `VERDICT: approve | changes`. Everything else is passed
  on as a quotation, cut to size and filtered for secrets, to the person and to the tasks
  that depend on it.
- **A file, not the terminal.** Okkutsu does not read an agent's terminal to guess that it
  has finished: that would be scraping output and calling it an event. A file the agent was
  asked to write is something it did on purpose. An agent that stops without one is shown as
  exactly that.
- **Amended after review: a name for each attempt.** The first version used one name per
  task. Another agent in the same working copy could write it first, so a builder could
  write its reviewer's verdict. Each attempt now has a name with twelve random hexadecimal
  digits, told only in its brief; only that file is read; a report counts only for the
  session its task is working in; other files named like reports are cleared away before
  the work is committed.
- **Amended after review: nothing unseen.** Reports are quoted whatever ends their lines,
  and characters that cannot be seen or that turn text around are written out where the
  person decides on what they read, and in file names.
- **Only "finished" is finished.** A report that does not say so, or gives no clear
  verdict, waits for the person.

Rejected: structured output over the agent's own protocol (only Unified Mode has one, and
the task must work the same in Native Mode); letting a report name the files it changed
(git says that); letting a review's findings be sent on as a new task (they are a quotation
in the next brief, marked as unchecked).

## D-050 Evidence ends a task, loops are counted, and the person can always decide (accepted, 14 Dec 2026, v0.3)

- **Evidence.** A task is done when its report says finished, git has been asked what
  changed, and, where the task asks for it, the project's test command has ended with exit
  status 0. The test command is the person's own line, typed once per project and run by the
  host in a terminal tab they can watch, in the task's folder. A test run that was ended from
  outside has no result and is not called a failure.
- **Two loops, both counted.** Failing tests send a task back to its agent with the command
  and its exit status. A review that asks for changes sends the reviewed task back with the
  findings, and runs again after it. Each start counts against the task's attempts (1 to 5,
  default 2). At the limit the task fails, says why, and everything behind it waits.
  Nothing repeats beyond the limit by itself.
- **The person's word.** A task that waits for them can be tried again with their own note,
  given to another agent, called done, or, for a review, approved or sent back in its place.
  What they decide is recorded and shown as theirs, never as something that was checked.
  Their verdict in a review's place stands whatever the tests did.
- **Nothing starts by itself after a break.** Quitting Okkutsu, or the window starting over,
  leaves the run paused. Tasks that were working wait for the person.
- **One agent in a copy.** A task that waits for the person keeps its working copy, and an
  earlier attempt's session is closed before the next starts there.

Rejected: a time limit per task (an agent waiting for a permission answer is not stuck, and
ending it would be answering for the person); deciding from an agent's output that it is
"stuck"; automatic repair tasks that Okkutsu writes.

## D-051 Safeguards are the host's own count, and say what they cannot see (accepted, 14 Dec 2026, v0.3; amended the same day after review)

- **An allow list, empty at first.** A run starts only agents the person switched on, in
  Settings or in the panel. The host keeps to the list whatever it is asked.
- **Counted where it cannot be uncounted.** Agents at work at once (1 to 4, default 2) and
  starts per task are counted by the host from the briefs it kept and the sessions it
  started. The interface follows the host's count. The self-test asks the host directly, as
  a mistaken interface would, and it refuses.
- **What these are not.** They are not a wall against the interface, which is Okkutsu's own
  code inside the same trust zone, and they do not count an agent the person starts outside
  a run. Saying so is part of the safeguard.
- **Every brief is shown; a subscription can be waved through.** Sending a brief sends the
  task's text to that agent's provider. "Do not ask again for this agent in this run" is
  offered only where the agent's use is known to come out of a subscription. Amended after
  review: it was first withheld only for API keys, which let an agent that does not say how
  it bills be waved through.
- **No substitution, no fallback.** A task's agent changes only when the person gives it to
  another. An agent that hits its limit, loses its sign-in or fails to start leaves its task
  waiting. Okkutsu never moves a task to another agent, another provider or another way of
  billing.
- **Cost is only what is reported.** A run can pause scheduling when the cost its agents
  report reaches an amount. Only a conversation in Unified Mode reports one, and not every
  agent does. The field says that an agent in its own terminal is not seen by it. No account
  page is read, nothing is estimated, and remaining allowance is never shown.

Rejected: a spending cap presented as a guarantee; reading usage from an agent's terminal;
a default list of "all installed agents" (installing an agent is not agreeing to send it a
project).

## D-052 A build ahead of its gates is labeled a candidate (accepted, 14 Dec 2026)

The tree said 0.1.1 while it held all of v0.2, v0.2.1 and v0.3, because each of those numbers
waits for a gate that only the development Mac and the owner can close (RELEASE-READINESS.md).
That kept three numbers honest and made a fourth one wrong: a disk image named 0.1.1 that
holds Orchestration is mislabeled too.

- The tree is labeled **`0.3.0-rc.1`**: a candidate for 0.3.0, not 0.3.0. The app's Settings,
  the disk image's name and `TERM_PROGRAM_VERSION` all say so.
- It becomes 0.3.0 when the three gates have passed: v0.2's acceptance run with the real
  agents, v0.2.1's working arc measured again, and v0.3's round on the development Mac with
  a run with the real agents. Until then no document calls any of the three done.
- 0.2.0 and 0.2.1 are not built as numbers of their own. They were never handed over, and
  cutting them now would mean building three disk images from one branch for nobody. Their
  sections in CHANGELOG.md and RELEASE-READINESS.md stay, so what each added and what was
  verified for each can still be read apart.
- A candidate that is repaired becomes `rc.2`, and so on, once one has been handed over.
- The bundle's build number is the part before the hyphen, because macOS wants numbers there.

Rejected: staying at 0.1.1 (says less than is there); calling it 0.3.0 (says more than is
verified).

Closed on 14 Dec 2026. The third gate passed that day: v0.2's acceptance run, at its fourth
try, 62 of 62 checks with the real Grok Build and Claude Code on the development Mac
(RELEASE-READINESS.md). v0.2.1's and v0.3's gates had passed earlier the same day. The tree
was labeled **0.3.0** in commit `8cdc859`: the app's Settings, the disk image's name
(`Okkutsu-0.3.0.dmg`) and `TERM_PROGRAM_VERSION` say so. 0.2.0 and 0.2.1 stay unbuilt as
numbers of their own, as above. No candidate had been handed over, so there was no `rc.2`.

## D-053 The look follows the owner's reference; Zero Gravity's drawing is retired (accepted by the owner's direction, 19 Dec 2026)

Zero Gravity was approved on 13 December as the design direction, with the rule that it is
not redesigned. On 19 December the owner, using the 0.3.0 build, asked for exactly that: the
grey read as "opaque", the Launchpad and the Stage's panes were poor, and 0.3 was to be
"so polished that you can release it tomorrow". A first rework (near-black, layered, glossy)
was shown the same night. The owner's answer: an advance, but the interface "still looks
AI-ish and lacks personality", and ontivum.com is the design it should have the feel of.

- The visual layer is DESIGN.md section 21, taken from that site's own styles as read on the
  development Mac: one typeface (Hanken Grotesk) with a monospaced one for captions only
  (Fragment Mono), a page colour, four greys of ink, hairlines in two weights and one blue.
  Nothing is filled, shaded or rounded; a control is a word; what is chosen or at work is a
  1 px line of the blue along a hairline already there; the only filled control is the tab
  of a session that waits on the person.
- The reference is a light site. Light follows it closely. Dark is the same page with ink
  and paper changed over: Okkutsu's own reading, since a terminal is used in the dark at
  least as much. The owner has been shown both and has not yet said which they keep.
- What the interface does is unchanged: sections 8 and 12 to 17 of DESIGN.md stand, and so
  does every boundary in SECURITY.md. The orbit stays as the Launchpad's figure, redrawn as
  a stippled disc in a round window, with the same behaviour and the same cost limits.
- The rule in AGENTS.md now reads: the design in DESIGN.md is approved, section 21 for the
  look; it is not redesigned without the owner.
- Geist leaves the interface. It stays in the bundle as two font files for the floating
  Stage's bar, which AppKit draws from a font file; Hanken Grotesk is bundled as a web font.
- The terminal themes are Paper and Ink (the two defaults), Midnight and Graphite.
  `appearance.themeDark` now defaults to Ink; a stored Graphite stays Graphite.

Rejected: keeping Zero Gravity's drawing on a darker palette (that was the first rework, and
the owner's verdict on it is above); following the reference's light page only and dropping
dark; an interface kit or an animation library (AGENTS.md).

Verified: every screen in Chromium with a stand-in host, both appearances, by the interface
checks (TESTING.md A-5) and by eye. Not verified: WebKit on a Mac display (hairlines at
1 px, weight 470 of a variable font), and the native window's and the floating Stage's
colours, which were written without a compiler; they build in CI (commit `e3c083b`) and
have not been seen.

## D-054 The terminal engine is told the sheet's real colour, with no opacity (accepted, 19 Dec 2026)

The owner reported a black block behind the cursor and the placeholder text of an agent's
prompt. The sheet paints the terminal's background, so the engine's own was set to
`#00000000` to be see-through. But the engine uses that colour wherever it must know what is
behind the text: it blends dim text with it, draws inverse text in it, and reports it to a
program that asks (OSC 11). Told "transparent black", it drew black behind every dim or
inverse cell, and told programs the terminal was black whatever the theme.

- The engine's background is the sheet's real colour with two zeros for its opacity
  (`clear(bg)` in `tokens.js`): still see-through, and right wherever the colour is used.
  Anything that is not a six-digit colour is refused.
- A sheet that is not the focused one of several is painted in the theme's resting tone, and
  the engine is told that tone (`setResting`), so dim and inverse text match it too.

Verified: unit tests (`board.test.mjs`) and by eye in Chromium with the DOM renderer. Not
verified: the WebGL renderer on a Mac, which is what the app uses.

## D-055 What the person types on the Launchpad may be an agent's first message (accepted, 19 Dec 2026)

The Launchpad has a composer: the person writes what they want, picks an agent and a folder,
and presses return. Until now an agent could be started with a first message only from a
handoff the person had read and approved, named by a token, so that the interface could not
start an agent with words of its own (D-037, SECURITY.md).

- `spawn` takes a second kind of first message, `ask`: the words typed in the composer. The
  host cleans them (`AgentCatalog.typedFirstMessage`): characters that are read but not
  seen and control characters other than a line end and a tab are removed; nothing is taken
  out for what it says, since these are the person's own words to their own agent; at most
  32,000 characters.
- They travel the way a handoff does: in the new session's environment, handed to the agent
  as one argument, never in a command line a shell reads and never typed into a terminal.
  Words that start with a dash, or an agent with no place for a first message, start the
  agent without them, and the interface says so and keeps the words (D-037's `dropped`).
- A Unified conversation is opened first and given the words when its agent is ready, as if
  they had been typed there (`UnifiedView.begin`).
- Files the person attaches are named in the message by their paths, one a line. The paths
  come from the system's open panel (`files.choose`); Okkutsu opens none of them.
- Nothing starts before return or the Start button, and Okkutsu adds no words.

Why this keeps the boundary: the rule protects a handoff, where text gathered from a folder
and from another agent must be the text the person read. The composer's text has no such
source: it is the keyboard. And the interface already carries the person's keys to every
terminal, so starting an agent with typed words gives it nothing it could not do a moment
later by typing them into that agent.

Rejected: opening the agent and typing the words into its terminal (Okkutsu never types into
an agent); a confirmation sheet like a handoff's (there is nothing to review that the person
did not just type).

Verified: unit tests and browser checks in the interface; the host's tests
(`AgentCatalogTests`) pass in CI on macOS (commit `e3c083b`). Not verified: `spawn` taking
the words in the real app, and a real agent given them.
