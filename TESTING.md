# Testing

Last updated 14 December 2026. Findings live in [FEASIBILITY.md](FEASIBILITY.md); this file says
how to reproduce them and what still needs a person or a different Mac.

**Rule.** Only results from a real Mac count as macOS verification. Headless or cloud Chromium
renders of the interface are useful for layout, not for terminal, media or windowing behaviour.

## Where things were verified

| Machine | What ran | When |
|---|---|---|
| Development Mac: M5 Max, 48 GB, macOS 27.2 | Spike: P-1, P-2 (six runs), P-5. v0.1: A-1, A-2 (nine runs; every check passed in the last six), A-3. v0.1.1: A-1, A-2 (72 of 72), the crash run, restore, A-3, and the measurements in RELEASE-READINESS.md | 13 Dec 2026 |
| CI: GitHub-hosted Apple silicon runner, macOS 26 (virtual, no GPU) | v0.1.1: A-1 with the disk image, A-2 (71 of 71), the crash run (11 of 11), A-3 (53 Swift, 33 interface). Every push since. v0.2 as built, commit `928aaa3`, with a stand-in agent: A-2 (221 of 221), the crash run (17 of 17), A-3 (202 Swift, 67 interface) | 14 Dec 2026 |
| CI: Linux, Chromium | A-5 (28 of 28 in v0.1.1, 193 of 193 with v0.2, 235 with v0.2.1) and the interface unit tests. Not macOS verification | 14 Dec 2026 |
| Target Mac: M3, 16 GB | Nothing yet | — |

## The v0.1 app

### A-1 Build

```bash
cd app && scripts/build.sh
```

Produces `app/build/Okkutsu.app` (ad-hoc signed, about 2.8 MB; the disk image about 1.5 MB); `--dmg` also writes
`app/build/Okkutsu-<version>.dmg`; `--debug` enables the web inspector. The first build installs the npm
packages (xterm.js, Geist, JetBrains Mono).

**First launch (ad-hoc signed, not notarized).** macOS refuses to open a downloaded copy the first
time. Control-click `Okkutsu.app`, choose Open, then Open in the dialog; or allow it in System
Settings, Privacy & Security. A copy built on the same Mac opens normally.

### A-2 Self-test

```bash
cd app && scripts/selftest.sh
```

`scripts/selftest.sh [name] [arguments for the app]` starts the built app with `--selftest`,
writes to `results/<name>/` (default `run`), prints how many checks passed, the measurements and
anything it could not check, and fails if a check failed. About a minute. The window stays above other windows while it runs (its drawing is what is
checked). It goes through v0.1 with the app's own controls: Launchpad, a workspace with a login
shell, typing and output, presence from OSC 7501 written by the test into its own shell, the
docked Stage with a synthetic clip (never a website), the 80-column rule, splits, Smart Focus
quieting and releasing the clip, close confirmation, palette, find, every Settings section, dark
appearance, float and dock, the now-playing chip, and closing the last workspace. Since v0.1.1
it also floods a shell with `yes` for three seconds (the backlog stays bounded, Control-C still
gets the prompt back, host memory stays flat), pastes text that contains an end-of-paste marker into
`cat -v` (one paste arrives), and asks for the microphone from a Stage page (refused). It types
only into shells it opened and never runs an agent. Optional: `--test-sites` loads one YouTube video,
muted, and records pause, mute and suspension (needs a normal network); since v0.2 it then does
the same for YouTube Shorts and for TikTok's and Twitch's own pages, and for each records first
whether a video was there at all without signing in. It never signs in and never clicks on a
page. Its records are what a platform's "tested" flags are set from, by hand (D-041). Each record
has WebKit's own word for the playback state and, beside it, whether Okkutsu itself shows the
page as playing (`shown_as_playing`): the two can differ, and only the second is what the
person sees. Last it asks for one page that is not https (`http://example.com/`) and records
whether it loaded, how the Stage named it and what the Stage said (`sites.more.plain_http`).
`--test-agents` starts the detected agents and records their status reports.

Since v0.2 the run also goes through the Stage's profiles (D-042) with a plain local page: a
mark stored in one profile is not there in another, each profile still has its own mark after
changing back and forth, removing the profile in use goes back to Main and takes its store out
of WebKit's list, and Main is untouched. And a window a page asks for is not opened, with the
Stage saying so (D-043): in its column when docked, in the main window when it floats. Since
the Stage's review (D-045) it sends the page to an address that never answers (a port of the
run's own on this Mac that takes the connection and says nothing) and checks that the Stage
goes on naming the page that is showing. It also signs the profile in use out while a page inside the site
is open, and checks that the Stage gets another web view, that the site's front page is what
opens and the address that was open never is again, and that the profile's storage is gone.
Main is kept in memory for the run and the extra profile is made under an identifier of the
tests' own, so the person's own Stage sign-ins are never touched; the results name no store
but that one.

**Motion (v0.2.1, D-046).** The run measures Orbital Motion and checks its rules, in the app
itself. On the Launchpad: the orbit left alone is drawn ten times a second and never with the
display; with a pointer over it (a pointer event of the test's own; the real pointer is never
moved) it is drawn with the display and goes calm again when the pointer leaves; the dashes
gather at an agent's pill; choosing an agent sends the ripple and opens that agent's menu; and
under reduced motion the orbit stands still, then moves again. It records how often the
display drew meanwhile, the gaps between its frames (`orbit_left_alone`,
`orbit_answering_the_pointer`), what one drawing costs in script time, and what the app's
three processes used in each state, as a share of one core (`test.load`: the app's own
process and the two of WebKit's that draw the interface, where WebKit says which they are).
In a workspace: the Launchpad leaves above a workspace that already has the keyboard; a closed
panel is out of the page in the same turn and gone after its fade; and with the Stage docked,
six changes of layout are made while keys are typed, once eased and once as cuts under reduced
motion. Recorded: `keystroke_echo_while_the_layout_eases_ms` beside
`keystroke_echo_while_the_layout_cuts_ms`, and how many times the Stage's own view faded in
(three while easing, none while cutting). The load with one idle shell and with an agent's
working arc turning is recorded too (`load_one_shell_idle`, `load_one_agent_working_arc`). A
check that a real pointer over the window, or the window losing its place in front, would
spoil is reported as not checked, not as failed. Whatever the run changed in Settings is put
back at its end.

**Results, v0.2.1, 14 Dec 2026, commit `5fb0aed`.** CI Mac: 233 of 233, with the orbit's
checks reported as not checked (that Mac shows no motion). Development Mac, the window in
front throughout: 242 of 242, crash run 17 of 17; the measurements are in
RELEASE-READINESS.md. A run there with another app in front for most of it gave 233 of 234:
the failure and three empty passes were the self-test's own (it took "nothing moved because
the window was not in front" for a result), repaired since.

**The interface's process ending (D-022).** A second run ends WebKit's process for the interface
on purpose, then checks that both shells are still the same processes, the layout, grid and focus
are back, the screens are drawn again and the programs were told to redraw:

```bash
cd app && scripts/selftest.sh crash --test-crash
```

The media checks play `app/test-media/clip.mp4`, never a website: six seconds of a synthetic
test pattern with a tone, made once with
`ffmpeg -f lavfi -i testsrc2=size=640x360:rate=30 -f lavfi -i sine=frequency=440 -t 6 -c:v libx264 -preset slow -crf 34 -pix_fmt yuv420p -movflags +faststart -c:a aac -b:a 32k -ac 1 -shortest -map_metadata -1`
and kept in the repository so that builds and CI need no `ffmpeg`.

Restore at launch is checked across two launches with a folder of your choice (outside any
project; the app keeps its saved workspaces there instead of in Application Support):

```bash
cd app && mkdir -p /tmp/okk-restore results/r1 results/r2 && open -W -n build/Okkutsu.app --args --selftest --results "$PWD/results/r1" --test-restore /tmp/okk-restore && open -W -n build/Okkutsu.app --args --selftest --results "$PWD/results/r2" --test-restore /tmp/okk-restore
```

The first launch opens that folder as a workspace, splits it, moves the second shell into a new
`okk-sub` folder and quits; the second checks the workspace, both sessions, the split, that the
second shell is back in `okk-sub`, and that no agent was started (`restore_*` in `r2`). Verified
on the development Mac, 13 Dec 2026. Delete the folder before running it again.

Output: `results.json` and PNG snapshots (git-ignored: they contain paths and machine details).

| Field | Meaning | Pass |
|---|---|---|
| `interface` | Every named check, `true` or `{ok, detail}` | all ok, no `*_exception` |
| `interface_errors`, `rejected_messages` | Script errors in the interface; bridge messages refused | empty, 0 |
| `snapshots_window_visible` | Whether the window was on screen at each snapshot | all `true` |
| `interface.keystroke_echo_ms` | Key sent to its echo parsed by xterm.js, through the PTY | p95 < 5 |
| `interface.throughput` | 9.4 MB of output through the PTY and the terminal engine | record MB/s |
| `interface.flood` | Three seconds of `yes`: host memory before, during and after; seconds from Control-C to a prompt | flat; under a second |
| `interface.not_checked` | What this run could not check and why (a window under 1180 points has no orbit) | empty at 1440 by 900 |
| `interface_before_crash`, `interface` | With `--test-crash`: the checks before and after the interface's process ended | all ok |
| `interface.stage_page_*` | From the Stage page's own world: no bridge, no controls, no app files | ok |
| `interface.stage_page_screen_share` | A fact, not a check: whether a page in the Stage is offered `getDisplayMedia` at all (`"function"` or `"undefined"`). Looked at, never called | record it |
| `interface.sites` | With `--test-sites`: playback state and the video's time and mute after each action, for YouTube; under `more`, the same for YouTube Shorts, TikTok and Twitch, each with `video_found` | as described |
| `interface.profile_*`, `refused_window_*`, `floating_stage_says_*`, `load_that_has_not_arrived_*`, `signed_out_*`, `signing_out_*` | Since v0.2: the Stage's profiles keep separate storage and a removed one's store is gone; a window a page asks for is not opened and is said; signing out closes the page and opens the front page | ok |

**Results, development Mac, 13 Dec 2026.** Every check passed in the last six runs (58, 58, 61,
61, 64 and 64 checks, as checks were added), with no interface errors and no rejected messages.
The runs found real bugs, all fixed since: a false docking warning, the Stage drawn over a
dialog, YouTube undoing a mute, and the Launchpad not redrawn behind other windows. Interface boot 209–305 ms. Keystroke echo median
1 ms, p95 3–5 ms, max 4–5 ms. Throughput 8.7–15.5 MB/s. Grid 172×36 at 1440×900, 8×22 px cells,
WebGL renderer. YouTube (signed out, two runs on a normal network): pause held the time still,
play resumed, WebKit suspension stopped it and release restarted it; with the mute fix (D-018),
mute held through a 3 s pause and the next play. Later runs on a slow network (15 s to load apple.com) never got YouTube's player
started; no conclusion drawn from those.

**Results, v0.1.1, development Mac, 13 Dec 2026.** 72 of 72 (the run still had one check that
has since been turned into a recorded number), crash run 11 of 11, restore 2 of 2 and 5 of 5, no
interface errors, no rejected messages. Boot 227 ms, keystroke echo median 1 ms and p95 2 to 4 ms,
throughput 18.5 and 19.6 MB/s. The measurements are in RELEASE-READINESS.md.

**Results, v0.1.1, CI Mac (macOS 26), 14 Dec 2026.** 71 of 71, and 11 of 11 in the crash run, no
interface errors, no rejected messages, at the same 1440 by 900 window and 172 by 36 grid as the
development Mac (the self-test keeps its window size on the runner's smaller screen). The runner
is virtual, draws one device pixel per point and has no GPU, so its timings (boot 2.7 to 5.2 s,
2.5 MB/s) say nothing about a real Mac. Keystroke echo there: median 1 ms, p95 5 ms. Flood:
Control-C to prompt 0.13 s, host memory +1 MB.

**Results, v0.2 as built so far, CI Mac (macOS 26), 14 Dec 2026, commit `198a1b5`.** 208 of
208, and 17 of 17 in the crash run, with the stand-in agent. Keystroke echo median 1 ms, p95
5 ms; Control-C to prompt after the flood 0.13 s, host memory +1.8 MB during it (reading was
not paused once in that run; why not on the runner was not looked into). The new steps this
covers: agent checks and the Switch, a Unified conversation, project
context and a handoff, pictures, and the Stage's profiles (two profiles with storage of their
own, a removed profile's store gone from WebKit's list while the app runs, a page's own window
refused and said, Main untouched). Commit `15dc95f` added four checks of a conversation whose
agent needs a sign-in: 212 of 212, crash run 17 of 17, 195 Swift tests. Commit `928aaa3`
(the repairs after the Stage's security review, D-045) added nine: 221 of 221, crash run 17 of
17, 202 Swift tests. Among the nine: a load that has not arrived does not rename the Stage,
signing out gives the Stage another web view on the site's front page with no storage left,
and the refused window and the page in the browser are said whether the Stage is docked or
floating.

**Results, v0.2, development Mac (M5 Max, macOS 27.2), 14 Dec 2026, commit `b1e3fd5`.** The
first run of v0.2 on a real Mac. Build: pass. Interface tests 67 of 67. Self-test 208 of 208
in each of four runs (plain, plain again, `--test-sites`, `--test-agents`), crash run 17 of
17, no interface errors, no rejected messages. Keystroke echo median 1 ms, p95 2 to 4 ms;
throughput 16.7 to 21.3 MB/s; interface boot 218 to 309 ms; Control-C to prompt after the
flood 0.13 s. Two things went wrong, neither in the app:

- Swift tests: 192 of 195. All three failures are `testAsksARealProgramThroughAShell`: a
  login `/bin/sh` on macOS runs `path_helper`, which puts the system's folders (Homebrew's
  among them) ahead of the test's own folder, so the real Codex on that Mac was found instead
  of the test's stand-in named `codex`. The probe was right and the test was wrong; its
  stand-in now has a name no real program has.
- On three runs the summary ended as failed with "snapshots taken while the window was
  covered": another app on that Mac came to the front two seconds after Okkutsu each time.
  The checks all passed; those runs' pictures show a covered window and prove nothing about
  drawing.

**Sites, development Mac, 14 Dec 2026 (`--test-sites`, signed out, muted, no clicks).** The
window was covered during this run (above), so it is a first look and no more.

| Site | A video without signing in | Pause | WebKit's state | Mute | Suspend and release |
|---|---|---|---|---|---|
| YouTube, watch page | yes | holds | follows | holds | work |
| YouTube Shorts | yes | the video stops | does not follow: "playing" after the pause, "paused" where "suspended" was expected | not concluded | not concluded |
| TikTok | none when the page had loaded | the first did not hold | — | not concluded | worked later in the run |
| Twitch | a video element of no size; nothing played | — | — | — | — |

Nothing here earns a "tested" mark beyond YouTube's watch page, and none was set.

**Second round, development Mac, 14 Dec 2026, commit `928aaa3`.** Build: pass, no compiler
warnings. Interface tests 67 of 67. Swift tests 202 of 202. Self-test 221 of 221 with every
snapshot of a visible window, crash run 17 of 17, and 221 of 221 again with `--test-sites`;
no interface errors, no rejected messages. Keystroke echo median 1 ms, p95 1 to 2 ms;
throughput 18.7 and 19.8 MB/s; interface boot 207 to 301 ms; Control-C to prompt after the
flood 0.13 s. The Stage was docked and floating in turn during the profile checks, and both
ways of saying a refused window and a page in the browser passed. A page in the Stage has no
`navigator.mediaDevices` at all, so it is offered neither the microphone nor screen sharing.

**Sites, second round (`--test-sites`, signed out, muted, no clicks, window in sight).**

| Site | A video without signing in | Pause | WebKit's state | Mute | Suspend and release |
|---|---|---|---|---|---|
| YouTube, watch page | yes | holds | follows | holds | work |
| YouTube Shorts | yes | holds | follows | holds | work |
| TikTok (`/explore`; the page's title is "Log in") | yes | holds | follows | holds | work |
| Twitch (front page, a live channel) | yes | holds (the stream's clock goes back to 0) | does not follow: "paused" twice while the video was playing | holds | work |
| A page that is not https | not loaded; the Stage stayed on the page before | | | | |

One clean run after a first look that was not clean is not enough for a "tested" mark, so
none was set. WebKit's state being wrong for Twitch is why each record now also says what
Okkutsu itself shows (`shown_as_playing`).

**The acceptance run (A-7), first try in that round: not finished.** RELEASE-READINESS.md
says what it did and why it stopped: the Mac was in use during the run, and Claude Code
2.1.346 asks its trust question without numbered answers.

**The acceptance run (A-7), second try, commit `1c4adda`: 56 of 60 in 2 minutes 17 seconds.**
It ran to the end untouched. Two checks failed on a fault since fixed (a Grok Build
conversation asked for again two seconds after it was closed), and two because a full-screen
video on another desktop kept the window out of sight (a stale picture, a paused Stage).
RELEASE-READINESS.md has the account. 13 of its 14 pictures were taken with the window out of
sight and are not evidence of what the app drew.

**Agents, development Mac, 14 Dec 2026 (`--test-agents`).** All three report their state to
the tab: Claude Code 2.1.346 ("needs you: asks to trust this folder"), Codex 0.177.1 ("needs
you: has a question"), Grok Build 2.0.21 (idle; it names its program as its host binary,
`agent-host-2.0.21-…`, which is what the tab then shows). The run answered none of them.

### A-3 Unit tests

```bash
cd app && npm test
```

```bash
cd app && DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer swift test
```

v0.1.1 had 33 Node tests (split layout, the 80-column rule, tab folding, shortcuts, palette
matching, paste sanitizing, the orbit's dashes and fade) and 53 XCTest cases (signal scanner
with split sequences and both terminators, presence, settings validation and storage, shortcuts,
recents and resumable sessions, the replay buffer and mode tracker, and real PTY sessions: last
output before an exit, flow control under `yes`, replay after a flood, a shell that ignores
hang-up, and 40 sessions leaving no descriptor behind).

v0.2 brings them to 71 Node tests and 206 XCTest cases; v0.2.1 to 76 and 207 (the orbit's
new behaviour as a formula of time: a dash keeps its place in the approved still picture,
gives way to a pointer by no more than it should, is held by an agent, rides a ripple, and is
the same at any frame rate; and that a process's processor time is counted in milliseconds). Added on the interface side: what the
Switch offers for a given agent, the conversation view's Markdown (nothing an agent writes
becomes markup), the project-context model, picture previews. Added on the host side:

- `AgentCatalogTests`, `AgentProbeTests`: the bundled catalog reads; a command line quotes
  every word the way the shell that reads it does; a typed model name cannot become a flag or
  a command; a first message is never on the command line and arrives whole through every
  shell without anything in it being run; a probe's answers are read into sign-in and billing,
  and another program of the same name is told apart.
- `UnifiedSessionTests`, `LineDiffTests`: a whole conversation with the stand-in agent
  (`Tests/fixtures/fake-acp-agent.mjs`, a real process on real pipes): messages, thoughts, tool
  reports, a plan, an edit allowed and refused, a cancel that never counts as allowing,
  options, an agent that dies, a newer protocol refused in plain words, a sign-in that ended,
  images taken and refused.
- `ContinuityTests`: the store and its file modes, every rule of the secret filter compiled by
  the engine that runs it, a real repository read without running the filter program it names,
  the handoff text and its limits, fingerprints that tell which files changed across a switch.
- `PicturesTests`, `PictureEncoderTests`: file kinds by their own bytes, sizes read from
  headers, a path as a terminal is given it (every character a shell could read is escaped),
  the private folder and its sweep, PNG and JPEG written from pixels.
- `StageTests`: the platform list against the settings, which platform a page belongs to,
  look-alike hosts, the front page another profile starts at, profile names and limits, a
  stored file that is not taken on trust.

All pass on macOS 26 in CI.

### A-5 The interface in a browser, with a stand-in host

```bash
cd app && npm install --no-save playwright && npx playwright install chromium && npm run check
```

`web/test/harness/` serves the interface exactly as bundled and gives it a fake host, then drives
it in Chromium: the orbit is on a canvas, moves, and stops when the window is inactive or motion
is reduced; output is drawn and acknowledged in bytes; a paste cannot end itself; VoiceOver turns
screen-reader mode on; and after a reload with live sessions the interface adopts them without
starting anything. 28 checks in v0.1.1; 193 with v0.2, which adds the Switch for each kind of
agent, a Unified conversation from first message to a refused permission, the handoff sheet and
what it sends, pictures by paste, drop and file panel (with the picture helper's own function
run on real pictures), and the Stage's platforms, notes and profiles. 235 with v0.2.1, which
adds the orbit answering a pointer and an agent, Low Power Mode, what arrives and leaves and
that it is out of reach at once, layout that eases only a sheet's far edge, the regions of the
bar's controls measured where they come to stand, and all of it cut under reduced motion. It
runs in CI on Linux.
Useful for the interface's own logic; it is not macOS verification. `npm run harness` serves
the same page for looking at by hand.

### A-6 CI

`.github/workflows/ci.yml` runs A-1 (with the disk image), A-2, the crash run and A-3 on
`macos-26`, and A-3's interface tests plus A-5 on Linux, on every push to a working branch and
every pull request. Failures and the self-test's numbers appear on the run as annotations
(`scripts/ci-annotate.py`, `scripts/selftest-summary.py`); results and the disk image are kept as
an artifact for 14 days.

### A-7 The acceptance run of v0.2, with the real agents

```bash
cd app && scripts/acceptance.sh
```

The gate for v0.2 (RELEASE-READINESS.md), on a Mac where Grok Build and Claude Code are signed
in. It makes a throwaway git repository with a three-line calculator and a test, opens it as a
project, and then drives the real app as a person would (D-044 says exactly what it may press):

1. Both agents are found, signed in on the owner's own plans, with no billing variable set.
   Otherwise it stops there and sends nothing.
2. A YouTube page plays in the Stage, muted, for the whole run.
3. Grok Build is started in Unified Mode from the Switch with one of its own models and a
   reasoning level, and is asked to add a function and a test. The run is in another tab when
   the agent asks for permission: the tab must say so, Smart Focus must raise its notice and
   quiet the Stage. The files are then checked from the run's own shell, and the tests run.
4. A picture of the run's own window, with a code printed in it, is pasted into the
   conversation. The agent must take it and say the code. The run first waits, up to 90
   seconds, for its window to be in sight: a window that cannot be seen is not drawn again,
   and a picture of it would show an earlier moment. If it never is, no picture is sent.
5. The Switch is opened from that conversation for Claude Code (Native Mode, a model and a
   level). The handoff sheet must show the repository as git has it and what Grok Build was
   asked; it is approved; Claude Code is started with it as its first message and continues
   the task in its own interface. Both agents' work must be in the files and the tests pass.
   At Claude Code's own questions (trusting the folder, editing the two files) the run reads
   the answers off the screen, moves the agent's pointer to the plain "yes" with the arrow
   keys, and presses Return only once the pointer is seen there
   (`app/web/js/selftest-answers.js`, with tests of its own).
6. The Grok Build conversation is closed and returned to at once from the project's record:
   it must load from Grok Build's own record and remember what it did. (Grok Build refuses a
   conversation its ending process still holds; Okkutsu asks again for up to ten seconds.)
7. Failures on purpose: the agent's process is ended as it starts ("Start again" must work),
   and Grok Build is started with no sign-in ("needs you to sign in", nothing can be sent,
   "Try again" works once the sign-in is there). The other sessions, the files and the git
   history must be as they were.

It takes about three minutes when all goes well (the second run took 2 minutes 17 seconds),
longer when an agent is slow, and uses a little of both plans. Results:
`app/results/accept/results.json`, with pictures. Not run in CI: there are no agents there.
Leave the Mac alone while it runs: a key that reaches the app is a key in the run (Escape
stops an agent's turn), and quitting the app ends it. A run that is quit still writes what
it had found, marked "interrupted", and counts as failed. Keep the window in sight too: no
other app in full screen. The window stays above other windows and, where macOS allows it,
follows to the desktop in front, but a window that cannot be seen is not drawn and its video
is paused, and two checks need both.

### A-4 By hand, still to do

- On the target M3 / 16 GB: A-2 three times, then an hour of real work with Claude Code or Codex
  and a video playing; note any typing lag, dropped frames or fan noise. Memory in Activity
  Monitor.
- VoiceOver: Launchpad, tabs, a notice being announced, palette, Settings.
- P-4 below (YouTube signed in, Instagram, consent walls), now in the app instead of the spike.
- Floating Stage over a full-screen app.
- Pictures, from the real clipboard and the real Finder (the acceptance run uses a pasteboard
  of its own): a screenshot taken to the clipboard and pasted with `⌘V` into a conversation
  and into a terminal; a picture file dragged in from Finder; "Copy Image" in Safari or Chrome.

## Phase 0 spike

## P-1 Build the host spike

Requirements: Apple Silicon, macOS 14+, Command Line Tools (Swift 6), Node, `ffmpeg` (for the
synthetic test clip only).

```bash
spikes/host/build.sh
```

Produces `spikes/host/build/OkkutsuSpike.app` (ad-hoc signed, about 1.4 MB). Open it without
arguments for an interactive terminal; the Stage stays empty in that mode.

## P-2 Automated self-test

```bash
cd spikes/host && mkdir -p results/run && open -W -n build/OkkutsuSpike.app --args --selftest --results "$PWD/results/run" --scratch "$TMPDIR"
```

A window opens for about two minutes. It runs your login shell, then `claude` and `codex` (no
prompt is sent, so no model is called; each is quit with Ctrl-C after checking the foreground
process), and loads YouTube, Instagram and Google's sign-in page in the Stage with sound muted.
Use a scratch folder outside any project so the agents show their normal trust screens.

Output: `results/run/results.json` plus PNG snapshots. Results are git-ignored because they
contain your prompt, paths and machine details.

| Field | Meaning | Pass |
|---|---|---|
| `startup_ms_to_ui_ready` | Launch to terminal drawn and PTY spawned | < 1000 |
| `terminal_checks.echo`, `initial_size_matches`, `resize_reaches_pty` | PTY basics | `true` |
| `terminal_checks.decrqm_replies` | `?2026;2$y`, `?2004;2$y` mean recognized | both present |
| `terminal_checks.signals_seen` | BEL, OSC 9, 777, 133, title reached the page | all five |
| `terminal_checks.keystroke_echo_ms_tty` | Round trip through Okkutsu only, excluding drawing | p95 < 5 |
| `terminal_checks.throughput` | 2.2 MB of `seq` output | `ok`, record MB/s |
| `terminal_checks.agent_*` | Rendered, returned to shell, Ctrl-C presses | `rendered` and `returned_to_shell` |
| `native_signals` | OSC 7501 states detected in the host | Claude and Codex `blocked` appear |
| `smart_focus` | blocked → `suspended`, clear → `released` + `playing` | as described |
| `stage.neutral_video.page_world_sees_*` | Isolation | all `undefined` |
| `stage.neutral_video.page_fetch_of_app_scheme` | Isolation | starts with `blocked` |
| `stage.neutral_video.manual_pause_survives_suspend_release` | Person's pause respected | `paused` |
| `stage.youtube_watch.main_video_t0/t4s` | Real playback | `t` grows by about 4 |
| `terminal_steps[].window_visible` | Whether the window was on screen | record it |
| `memory` | Host footprint and new WebKit processes | record it |

Flags: `--default-scheduling` reproduces WebKit's default throttling of a hidden interface (D-008);
`--allow-app-nap` lets App Nap coalesce timers (D-009).

## P-3 Target Mac run (M3, 16 GB) — to do

1. Build (P-1) and run P-2 three times with the window frontmost and nothing else heavy running.
2. Record `startup_ms_to_ui_ready`, `keystroke_echo_ms_*`, `throughput`, `memory` in this file.
3. Open the app interactively, run `claude` in a real project, work for ten minutes with a YouTube
   video playing in another app; note any typing lag, dropped frames or fan noise.
4. Activity Monitor: memory of `OkkutsuSpike` plus its WebKit processes.

## P-4 Manual Stage checks — to do, needs the owner's accounts

Do these by hand; the spike never enters credentials.

1. YouTube signed in: in a build where the Stage is interactive, open YouTube, choose Sign in,
   enter your account. Record whether Google refuses ("This browser or app may not be secure")
   and at which step. Expected: refused (DESIGN.md section 18); the fallback is the browser.
2. YouTube consent wall: note whether a consent page appears in your region and that the Stage
   lets you answer it.
3. Instagram signed out and signed in: does a reel start playing, with sound, and does
   `requestMediaPlaybackState` report it.
4. Browser fallback: "Open in your browser" opens the same URL in your default browser, the
   Stage's copy pauses, and the Stage says the page is also open there, outside Okkutsu.
5. Since v0.2, with your own accounts, for each of Instagram, TikTok, Twitch, X, Reddit and
   Spotify: does the site's own sign-in form work in the Stage; does it stay signed in after
   quitting and opening Okkutsu again; does anything play. For Spotify: does a track play at
   all (FEASIBILITY.md). Then add a second profile in Settings, Stage, sign a second account
   in to one site there, and change between the two from the Stage menu.
6. A "Continue with…" button on any of them: the Stage should say that the page asked for a
   window, and offer the browser.

## P-5 Agent event capture

`spikes/agent-events/tools/pty_capture.py` runs an agent in a real PTY, optionally answers the
OSC 7501 query, follows scripted keystrokes and logs every OSC sequence. Commands and caveats are
in [spikes/agent-events/REPORT.md](spikes/agent-events/REPORT.md). Model calls cost the account
owner; keep prompts tiny and runs few.

To do: OpenCode once installed; `blocked:kind=question` from Claude (AskUserQuestion);
`StopFailure`.

## Production test plan (from Phase 1)

- Unit tests for the signal scanner (split sequences across reads, both terminators, base64
  messages, the `?` reply) and the presence state machine (idempotent, duplicate events).
- The P-2 self-test becomes an integration test target of the app, runnable on any developer Mac.
- Security regression checks run on every build: Stage page world sees no `window.webkit`; app
  scheme unreachable from the Stage; interface refuses messages from non-main frames.
