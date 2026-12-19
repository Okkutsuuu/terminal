# Testing

Last updated 14 December 2026. Findings live in [FEASIBILITY.md](FEASIBILITY.md); this file says
how to reproduce them and what still needs a person or a different Mac.

**Rule.** Only results from a real Mac count as macOS verification. Headless or cloud Chromium
renders of the interface are useful for layout, not for terminal, media or windowing behaviour.

## Where things were verified

| Machine | What ran | When |
|---|---|---|
| Development Mac: M5 Max, 48 GB, macOS 27.2 | Spike: P-1, P-2 (six runs), P-5. v0.1: A-1, A-2 (nine runs; every check passed in the last six), A-3. v0.1.1: A-1, A-2 (72 of 72), the crash run, restore, A-3, and the measurements in RELEASE-READINESS.md | 13 Dec 2026 |
| Development Mac, the same | v0.2 to v0.3, each as it was built (RELEASE-READINESS.md has every round). Commit `d8215bf`: A-1 with the disk image, A-3 (231 Swift, 112 interface), A-2 (308 of 308, the window in front, nothing "not checked"), the crash run (17 of 17), A-9 once with the real agents (26 of 26), A-7 with the real agents (55 of 58: not a pass). Commit `b898598`: A-1 with the disk image, A-3 (114 interface), A-2 (311 of 311, the window in front, nothing "not checked"), and A-7 with the real agents, 62 of 62: v0.2's gate, the last of the three. Commits `8cdc859` and `0ca4dca`, labeled 0.3.0: A-1 with the disk image, A-3, and A-2 of the copy installed from the disk image (below). The polish of 19 Dec, commit `f60b85a`: A-1 with the disk image and A-3 (234 Swift, 123 interface); A-2 not yet | 19 Dec 2026 |
| CI: GitHub-hosted Apple silicon runner, macOS 26 (virtual, no GPU) | v0.1.1: A-1 with the disk image, A-2 (71 of 71), the crash run (11 of 11), A-3 (53 Swift, 33 interface). Every push since. v0.2 as built, commit `928aaa3`, with a stand-in agent: A-2 (221 of 221), the crash run (17 of 17), A-3 (202 Swift, 67 interface). v0.3 as built, commit `badc210`, with a stand-in agent and the real git: A-1 with the disk image, A-2 (298 of 298), the crash run (17 of 17), A-3 (231 Swift, 108 interface); commit `d8215bf`: A-2 (299 of 299), the crash run (17 of 17), A-3 (231 Swift, 112 interface); commit `985286e`: A-1 with the disk image, A-2 (302 of 302), the crash run (17 of 17), A-3 (231 Swift, 114 interface); commit `0ca4dca`, the code of 0.3.0: the same, with 232 Swift tests. The polish of 19 Dec, commits `e3c083b` and `f60b85a`: A-1 with the disk image, A-2 (302 of 302), the crash run (17 of 17), A-3 (234 Swift, 123 interface); commit `9f42e8b`, with the Stage's history and the composer in the run: A-2 (322 of 322), the rest the same; commit `7b70580`, with the typefaces checked: A-2 (323 of 323) | 19 Dec 2026 |
| CI: Linux, Chromium | A-5 (28 of 28 in v0.1.1, 193 of 193 with v0.2, 235 with v0.2.1, 312 with v0.3, 339 with the polish of 19 Dec) and the interface unit tests (123). Not macOS verification | 19 Dec 2026 |
| Target Mac: M3, 16 GB | Nothing yet | — |

**The release, 14 December.** The development Mac built `0.3.0` twice, and each time checked
the app as a person gets it, copied out of the disk image into a temporary folder: at commit
`8cdc859`, A-1 with the disk image, A-3 (231 Swift, 114 interface) and A-2 of the installed
copy (311 of 311); at commit `0ca4dca`, the same with 232 Swift tests, and the installed
copy's self-test three times (311 of 311 each). The first of those rounds found that a second
working copy was refused in a place named through `/private`; `0ca4dca` repairs it, with a
test, and the last of those self-tests made both working copies in such a place
(RELEASE-READINESS.md, v0.3, "Verified").

## The v0.1 app

### A-1 Build

```bash
cd app && scripts/build.sh
```

Produces `app/build/Okkutsu.app` (ad-hoc signed, 5.5 MB with v0.3; the disk image 2.5 MB); `--dmg` also writes
`app/build/Okkutsu-<version>.dmg`; `--debug` enables the web inspector. The first build installs the npm
packages (xterm.js and the typefaces: Hanken Grotesk, Fragment Mono, JetBrains Mono, Geist).

**First launch (ad-hoc signed, not notarized).** macOS refuses to open a downloaded copy the first
time. Control-click `Okkutsu.app`, choose Open, then Open in the dialog; or allow it in System
Settings, Privacy & Security. A copy built on the same Mac opens normally.

**A question from macOS for every new build.** When a project, or the repository the
self-test reads its test clip from, is inside Downloads, Documents or Desktop, macOS asks
once whether Okkutsu may read that folder. An ad-hoc signed build is a new app to macOS each
time it is built, so the question comes back with every build. Only the person can answer
it; nothing in the app or its tests does. A self-test started behind a locked screen waits
at that question for ever: unlock the Mac first.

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

Since the polish of 19 December 2026 the run also goes through the Stage's history and the
Launchpad's composer. The history (step `stageHistory`): on a page of the run's own it takes a
step of the kind a site takes without loading a page, then presses Back and Forward, on the
Stage's own controls where it is docked, and checks the address and which of the two can be
pressed after each. (That page is given to WebKit as the answer to a request. A page made
from a string, as the run's other pages are, is kept out of a web view's history: the first
run of this step in CI showed it, with nothing to go back to.) Then it asks for the page again. That page was never on a network and its
host is nowhere, so the load cannot arrive: the check is that the Stage says whose page did
not load, keeps the page that is showing, and asks for the same address once more when the
page is asked for again. Going back to a page that has to be loaded again is not in the run:
it would need a website. The composer (step `composer`, only with the stand-in agent): the
run's own folder is made the project last opened, the stand-in is picked in the composer's
own menu, words that begin with a dash start nothing, and return on plain words opens a
conversation with the stand-in in that folder that begins with those words and gets its
answer. The step stops before return unless the composer names the stand-in, as a
conversation. An agent's own terminal interface started with typed words is not in the run:
no stand-in has one (A-4).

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
| `interface.interface_faces_loaded` | Since the polish of 19 December: Hanken Grotesk, Fragment Mono and JetBrains Mono each load from the bundle (a face that did not would be drawn in one of the system's) | ok |
| `interface.history_*`, `composer_*` | Since the polish of 19 December: Back, Forward and the page again in the Stage follow the press and a page that cannot arrive is said; the composer starts a conversation with the stand-in agent that begins with the words typed | ok |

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

**Fourth and fifth rounds, development Mac, 14 Dec 2026, commits `badc210` and `d8215bf`.**
Fourth: build with the disk image, no compiler warnings; interface tests 108 of 108; Swift
tests 231 of 231. Its self-test gave no result: the screen was locked, and macOS was asking
whether the newly built app may read the Downloads folder, where that Mac keeps its copy of
the repository; the self-test reads its test clip from there and waited for an answer nobody
could give. The app is signed ad hoc, so macOS asks this once for every new build, and only
the person can answer. Fifth, with the screen unlocked and the owner answering that question:
build with the disk image, no compiler warnings; interface tests 112 of 112; Swift tests 231
of 231; self-test 308 of 308 with the window in front, 40 pictures all of a visible window,
nothing "not checked", all 65 checks of the orchestration step; crash run 17 of 17. The
measurements are in RELEASE-READINESS.md (v0.2.1): the working arc now costs what an idle
shell costs.

**The acceptance run of v0.3 (A-9), once, commit `d8215bf`: 26 of 26 in 53 seconds.** Claude
Code built in a working copy of its own and wrote its report as asked, Okkutsu ran the tests,
Grok Build reviewed and approved, the work was staged and never committed, and the run
cleaned up after itself. RELEASE-READINESS.md has the account, step by step.

**The acceptance run (A-7), third try, commit `d8215bf`: 55 of 58 in 73 seconds.** The
window was in front and in sight throughout. The switch, the handoff, the picture's arrival
and both failures on purpose passed with the real programs. Two checks failed because the
run looked for "Return to it" 300 ms after opening the project's panel, before git had
answered and the list was drawn, so returning was never tried; one because Grok Build read
one letter of the eight-character code wrong, off a picture with half the pixels a
screenshot has. Both were the run's faults and are repaired (the run waits for the list; it
sends a picture as a screenshot is and says how the code was read). Not a pass: the next
try decides.

**Sixth and seventh rounds, development Mac, 14 Dec 2026, commits `97c69da` and `b898598`.**
Both built with no compiler warnings and passed 114 of 114 interface tests; the sixth also
231 of 231 Swift tests. Sixth: self-test 298 of 298 with another app in front for the whole
run, so the twelve checks of motion were reported as not checked; crash run 17 of 17. The
picture the acceptance run was about to send was looked at first, and was wrong: the right
size, 2880 by 1800, with the window drawn into one corner of it, one pixel to a point. The
two new checks had passed on its size alone. The acceptance run was held and none of the
owner's plan was used. Seventh, with the picture drawn through a context scaled to points
and a third check that something is drawn in every quarter: self-test 311 of 311 with the
window in front and nothing "not checked"; the picture whole and sharp (a capital letter 21
pixels tall where it had been 11); the working arc 3.7 % of a core in all against 3.1 % for
an idle shell in that run; keys while the layout eased 1 ms at worst. The acceptance run was
held again, because the Mac was in use: it starts only after the Mac has been left alone.

**CI, the same day.** `97c69da`: 231 Swift tests, crash run 17 of 17, 114 interface tests,
self-test 300 of 301. The one that failed was `keys_are_echoed_as_fast_while_the_layout_eases`:
one key of 24 reached the check's 500 ms limit while the layout eased, and the display went
505 ms without a frame in the same round. Five earlier runs of that check in CI had a worst
key of 4 to 20 ms and a worst gap between frames of 32 to 43 ms; the development Mac's worst
key is 1 to 2 ms. Nothing in that push runs before or during the check. The interface stood
still for half a second once, on a virtual Mac without a GPU; why is not known. `b898598`,
the next push: 302 of 302, the check passing. The check now waits up to three seconds for a
key, so a late one has its real time, and says which of the six changes was slow and how
long the display went without a frame in it; what fails is as before.

**The acceptance run (A-7), fourth try, commit `b898598`: 62 of 62 in 64 seconds. The gate.** It
ran on the build of the seventh round, and started once the Mac had been left alone for 60
seconds with the screen unlocked, the display awake and nothing in full screen. Okkutsu was in
front for the whole run, no key or click reached the Mac, and all 15 pictures are of a visible
window. Returning to the closed Grok Build conversation, never reached before, worked with the
real program: it was loaded from Grok Build's own record and the agent said what it had added.
The picture the run sent was 2880 by 1800 and drawn all over; Grok Build read seven of its
code's eight characters exactly and took a W for an M, which counts as read under the run's
one-character rule and is written down as `near`. RELEASE-READINESS.md has the account, and what
the run still does not show.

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
the same at any frame rate; and that a process's processor time is counted in milliseconds);
v0.3 to 108 and 231 (the rules of a run, and git with the real git: A-8), and the rules for what the
acceptance runs may answer, and for when a code counts as read off a picture, brought the
interface tests to 114 (D-044). Added on the interface side: what the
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
bar's controls measured where they come to stand, and all of it cut under reduced motion. 312
with v0.3, which adds the Agents panel from an empty allow list to three agents side by side
(A-8), and that each answer of a permission request says which kind it is. 339 with the polish
of 19 December, which adds the Launchpad's composer (a typed first message, D-055), the Stage's
back, forward, reload and address, and a tab's own name;
its pictures (`--shots <dir>`) are how the new look (DESIGN.md 21) was gone through screen by
screen. It runs in CI on Linux.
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
in. **Passed whole on the development Mac, 14 Dec 2026, commit `b898598`, at the fourth try:
62 of 62 in 64 seconds** (RELEASE-READINESS.md, "The acceptance run", has every try). It
makes a throwaway git repository with a three-line calculator and a test, opens it as a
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
   The picture has every pixel the display has for the window, as a screenshot has (the
   run's other pictures have one to a point). The code is eight characters, five of them
   random and in no text the agent is given. It counts as read when the agent's answer holds
   it, or holds it with one character taken for another; which of the two is written down
   as `accept_grok_reading` (`codeRead`, with tests of its own).
5. The Switch is opened from that conversation for Claude Code (Native Mode, a model and a
   level). The handoff sheet must show the repository as git has it and what Grok Build was
   asked; it is approved; Claude Code is started with it as its first message and continues
   the task in its own interface. Both agents' work must be in the files and the tests pass.
   A request in Grok Build's conversation is allowed once when it is about the repository's
   files, and refused once, with the agent's own answer, when it is for a command or for
   anything else (D-044, `requestAnswer`, with tests of its own).
   At Claude Code's own questions (trusting the folder, editing the two files) the run reads
   the answers off the screen, moves the agent's pointer to the plain "yes" with the arrow
   keys, and presses Return only once the pointer is seen there
   (`app/web/js/selftest-answers.js`, with tests of its own).
6. The Grok Build conversation is closed and returned to at once from the project's record:
   it must load from Grok Build's own record and remember what it did. (Grok Build refuses a
   conversation its ending process still holds; Okkutsu asks again for up to ten seconds.)
   The run waits for the panel's list of sessions, which is there once git has answered,
   before it looks for "Return to it".
7. Failures on purpose: the agent's process is ended as it starts ("Start again" must work),
   and Grok Build is started with no sign-in ("needs you to sign in", nothing can be sent,
   "Try again" works once the sign-in is there). The other sessions, the files and the git
   history must be as they were.

It takes about three minutes when all goes well (the second run took 2 minutes 17 seconds,
the third 73 seconds without the return, the fourth 64 seconds with it), longer when an agent
is slow, and uses a little of both plans. Four tries: the first three did not pass whole, and
the fourth, 62 of 62, is v0.2's gate; RELEASE-READINESS.md ("The acceptance run") has each,
with what failed and why. Results:
`app/results/accept/results.json`, with pictures. Not run in CI: there are no agents there.
Leave the Mac alone while it runs: a key that reaches the app is a key in the run (Escape
stops an agent's turn), and quitting the app ends it. A run that is quit still writes what
it had found, marked "interrupted", and counts as failed. Keep the window in sight too: no
other app in full screen. The window stays above other windows and, where macOS allows it,
follows to the desktop in front, but a window that cannot be seen is not drawn and its video
is paused, and two checks need both.

### A-9 The acceptance run of v0.3, with the real agents

```bash
cd app && scripts/acceptance.sh run
```

The gate for v0.3 (RELEASE-READINESS.md), on the same Mac and with the same two agents as
A-7, in the same kind of throwaway repository. **Run once on the development Mac, 14 Dec
2026, commit `d8215bf`: 26 of 26 in 53 seconds** (RELEASE-READINESS.md, "The run with real
agents", says what happened step by step). It drives the real app as a person would (D-044
says what it may press), in four parts:

1. **The run is written.** Both agents must be signed in on the owner's own plans, as in A-7,
   or nothing is sent. In the Agents panel the run allows Claude Code and Grok Build, then
   writes two tasks with the panel's own controls: T1, Claude Code builds `power(a, b)` with a
   test, in a working copy of its own, with the tests after it (`node test.js`); T2, Grok
   Build reviews T1 in a conversation (Unified Mode). The host must hold the run as written
   and must have started nothing. If it is not as meant, the run stops there.
2. **Start.** The first brief is shown before anything is sent. It must name the task, the
   working copy and its branch, who gets it and how it is billed, and the file the agent
   reports in. The working copy must exist, and the repository's own folder must be as it was.
3. **The work.** Each brief is read and sent from its sheet. Claude Code works in its own
   interface, in the working copy; the run answers its question about trusting that folder
   and those about writing the two files or its report, and nothing else. Okkutsu must read
   from git what changed, run the tests itself in a tab of their own, and only then offer
   T2's brief. Grok Build's requests are answered by the rule in D-044. The run must end with
   both tasks done: T1 reported "finished" in its own file and changed `calc.js` and
   `test.js` by git's word, the tests ended with 0, T2 gave a verdict of its own and changed
   no file, the host counted every start, every brief is kept as it was sent, and the
   repository's own folder is still untouched: one commit, nothing changed, nothing stashed.
   A review that asks for changes sends T1 back once (two attempts each); that is the product
   working, and the run follows it.
4. **Bringing it in.** The changes are shown first and must fit; "Stage in my folder" stages
   them and must say that nothing was committed; the folder then holds `power`, the tests
   pass there, and there is still one commit. The run is cleared, the working copy's folder
   is removed and its branch deleted, and the staged work stays.

It stops, and says where, as soon as a part does not hold: nothing is brought in from a run
that did not end with both tasks done. Results: `app/results/accept-run/results.json`, with
pictures, every brief as it was sent (`accept_run_briefs`), both agents' reports in their own
words (`accept_run_reports`) and everything the run pressed (`accept_log`). It takes a few
minutes (15 at most) and uses a little of both plans. The same care as for A-7: leave the Mac
alone, keep the window in sight, no other app in full screen.

Tried here without a Mac: the whole flow against the stand-in host in Chromium, with a
stand-in conversation that asks to run a command (refused), to change a file outside the
working copy (refused) and to write its report (allowed). 24 of its 26 checks hold there; the
two that do not compare words only the real host writes. That is a check of the run's own
script, not of the app, and not macOS verification.

### A-8 Orchestration (v0.3)

Four layers, from the rules to the real app. None of them starts a real agent: the self-test
uses only the stand-in (`Tests/fixtures/fake-acp-agent.mjs`), so it costs nothing of the
owner's plans. A run with the real agents is A-9, done once on the development Mac (26 of 26).

**The rules** (`web/test/orchmodel.test.mjs`, 32 tests, part of `npm test`). A run is data
and its rules are plain functions, so every rule is tried without a host or a page: tasks
start in order and the run ends when all are done; no more agents at once than the limit and
one at a time in a working copy; pausing stops new starts only; failing tests and a review
that asks for changes send work back, and both loops stop at the limit; only "STATUS:
finished" is finished; a start that fails, a silent stop and an unclear verdict wait for the
person; what the person decides is said as theirs; closing Okkutsu leaves the run paused; a
kept run is read back as known fields only; the two words read from a report and nothing
else; characters that cannot be seen are written out.

**Git, with the real git** (`OrchestrationTests`, 23 XCTest cases; `ContinuityTests` for the
filter rules). Each makes a throwaway repository with an uncommitted change and an untracked
file of "the person's", and checks afterwards that both are as they were.

| What must hold | Test |
|---|---|
| A working copy is made without touching the person's folder; a copy that could not be made leaves no branch | `testAWorkingCopyIsMadeWithoutTouchingThePersonsFolder`, `testACopyThatCouldNotBeMadeLeavesNoBranch` |
| A second working copy is made in a place named through `/private`, and a path that climbs out of the place is still refused | `testASecondWorkingCopyIsMadeUnderAPlaceSpelledWithPrivate` |
| The repository's hooks never run for Okkutsu's calls | `testTheRepositorysHooksDoNotRunForOkkutsusCommands` |
| Work is committed to the copy's own branch and nowhere else, whatever else shares its name, and not from a folder the copy's settings point at | `testWorkIsCommittedToItsOwnBranchAndNowhereElse`, `testANameThatReadsLikeTheBranchDoesNotChangeWhatIsCommittedOrStaged`, `testACopyThatPointsAtAnotherFolderIsNotCommitted` |
| Bringing in leaves the changes staged and uncommitted; git refuses to overwrite the person's work, and nothing moves | `testStagingLeavesTheChangesUncommittedAndGitRefusesToOverwriteThePersonsWork` |
| Bringing in obeys no merge setting (autostash, merge options, a signature program, fast-forward only) that a repository or an agent wrote | `testStagingObeysNoMergeSettingARepositoryOrAnAgentWrote` |
| A file git ignores in the person's folder is not overwritten | `testAFileGitIgnoresInThePersonsFolderIsNotOverwritten` |
| A conflict is named and nothing is merged | `testAConflictIsNamedAndNothingIsMerged` |
| Two copies are brought in one after the other, each beside what is there, with no commit | `testTwoCopiesAreBroughtInOneAfterTheOther` |
| A repository's own merge program is never run | `testARepositorysOwnMergeProgramIsNeverRun` |
| A repository that names filter programs gets no working copy, and its filter is never run | `testARepositoryThatNamesFilterProgramsGetsNoWorkingCopy` |
| Git LFS as the person set it up stays on; told by the repository to run programs, it is off | `testOnlyFilterProgramsTheRepositoryNamesItselfAreSwitchedOff`, `testGitLFSIsSwitchedOffWhereTheRepositoryTellsItToRunPrograms` (`ContinuityTests`) |
| Removing a working copy never loses work; only the copy itself is ever removed or forgotten, never what a link points at | `testRemovingAWorkingCopyNeverLosesWork`, `testOnlyTheCopyItselfIsEverRemovedOrForgotten` |
| A branch counts as brought in only while its work is still in the folder | `testStagedWorkIsOnlyHeldWhileItIsStillThere` |
| Each attempt reports in a file of its own name; every line of a quoted report is quoted | `testEachAttemptReportsInAFileOfItsOwnName`, `testEveryLineOfAQuotedReportIsQuotedWhateverEndsItsLines` |
| A brief says where each part comes from, and passes reports on as unchecked, with secrets filtered | `testABriefSaysWhereEachPartComesFromAndPassesReportsOnAsUnchecked` |
| The kept record: private, the host's own facts apart from the run, an unreadable file put aside, a working copy believed only in Okkutsu's own place | `testTheStoreKeepsTheRunAndTheHostsOwnFactsApart`, `testARunIsReadLenientlyAndItsNamesAreChecked` |
| A file's name with a line end or an unseen character in it is written out | `ContinuityTests`, the display test |

**The real app** (A-2, step `orchestration`, in every self-test run where the stand-in agent
is there; CI runs it on macOS). The host makes a git repository with an uncommitted change,
an untracked file and a `.gitignore`, and the step works the Agents panel as a person would,
with the real host and the real git. Two runs:

1. *Work, tests, review.* A build task with the tests after it, and its review. Nothing can
   be written before an agent is allowed; the host refuses an agent taken off the list; the
   first brief names the task and its working copy, which is made before anything is sent;
   the brief cannot be waved through, because the stand-in does not say how it bills; every
   brief is read and sent from its sheet. The tests fail once (the task goes back), the
   review asks for changes once (it goes back again), then both pass and the run ends. Git
   says what each attempt changed. A file the agent named like the review's report is
   neither read nor kept. The host counted every start. The person's folder is the same
   before, during and after. The changes are shown, then staged beside the person's own with
   no commit. The folder is not removed under an open session; ignored files are asked about;
   the branch goes without a question once its work is staged. Git itself is then asked, in
   the workspace's own shell: one working copy listed, no `okkutsu/*` branch, one commit, the
   two files staged, no merge note, no stash.
2. *Three side by side.* Three tasks that need nothing of each other, two agents at once.
   Two agents work at the same time, each in a working copy of its own, held at work until
   the step lets them go. Meanwhile: the third task waits and says it waits for the limit;
   the host is asked, as a mistaken interface would ask, for a third agent and for a start
   beyond a task's attempts, and refuses both; the person's folder is unchanged. Then all
   three finish, each copy holds its own work and no other, two copies are brought in one
   after the other with no commit, each copy says whether it is staged, and the branch whose
   work is nowhere else is named before it goes. Git is asked again at the end.

**The panel in a browser** (A-5): the same flows against the stand-in host, and what the real
app cannot easily be made to show: a long review that says what it does not show and asks
twice, invisible characters in a diff written out, the Git LFS note, a kept run that takes
back only the host's sessions, an unread report picked up, a paused brief not offered, a
repository with filter programs, a folder without git, the panel in a small window, the
keyboard's place kept through a question.

**What the two reviews found, and where each is now checked.** Commit `50ddb21` was reviewed
on its own for security and for correctness (SECURITY.md, "Orchestration").

| Found | Checked by |
|---|---|
| Bringing in by `git merge --squash` obeyed merge settings an agent can write | The staging tests above; the self-test's "no merge note, no stash" |
| A report file with a fixed name could be written by another agent | `testEachAttemptReportsInAFileOfItsOwnName`; self-test `run_a_file_named_like_another_tasks_report_is_neither_read_nor_kept`; browser check "a report from another session is ignored" |
| An ignored file in the person's folder could be overwritten | `testAFileGitIgnoresInThePersonsFolderIsNotOverwritten` |
| A repository's filter, or a Git LFS extension, could be run or bypassed | The filter and LFS tests above |
| A short branch name could mean a tag; a copy's settings could point elsewhere | The two tests named above |
| A removal could forget other working copies, or follow a link | `testOnlyTheCopyItselfIsEverRemovedOrForgotten` |
| "Staged" was said, and a branch deleted unasked, after the work had been unstaged | `testStagedWorkIsOnlyHeldWhileItIsStillThere`; browser check; self-test run 2 |
| Ignored files went with a folder without a word | Self-test `run_ignored_files_are_asked_about_before_the_folder_goes`; browser check |
| A report's line with another kind of line end could stand unquoted | `testEveryLineOfAQuotedReportIsQuotedWhateverEndsItsLines` |
| Unseen characters in a report or a diff | The `plain` unit test; the display test; browser check |
| A brief could be waved through for unknown billing | Self-test `run_brief_cannot_be_waved_through_where_billing_is_not_known`; browser check |
| A kept run could take a session by its number, or lose a report read while it was away | Unit tests "a run that was kept…", "when only the interface started over…"; browser checks |
| A report that did not say "finished" counted as finished; a ready task with no attempt left waited for ever; the person's verdict was overruled by the tests | Unit tests of those names |
| The host's limits were only tried through the interface | Self-test run 2: the host asked directly |
| An unreadable record was written over | `testTheStoreKeepsTheRunAndTheHostsOwnFactsApart` |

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
- Stop in a Grok Build conversation while it works: the turn ends and the conversation stays
  usable. No run presses it, so the Switch says "partly" for Grok Build's cancel until it has
  been seen to work (`app/config/agents.json`, PROVIDERS.md).
- The Launchpad's composer with a real agent's own terminal interface: words typed there
  arrive as the agent's first message, with Claude Code, Codex and Grok Build each. And
  shift-return in such a terminal: a new line, nothing sent. The self-test reaches the
  composer only with a conversation (A-2).
- The Stage's Back on a real site, where the page before has to be loaded again, and
  Attach on the composer (the system's own file panel).
- `@path` in a first message, and a pasted picture's path, with Claude Code, Codex and Grok
  Build each: whether the agent reads the file as text, attaches it, or ignores it
  (SECURITY.md, "Known risks to watch"). No acceptance run checks this.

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
