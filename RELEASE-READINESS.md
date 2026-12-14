# Release readiness

One section per version: what was verified and where, the measurements, the known limits, and
what only the owner can do. Numbers are measured, never estimated; where something was not
measured it says so.

## What is handed over, and where it is

| | Where |
|---|---|
| Source | Branch `claude/project-thread-zzyu4e`, pull request #3 (draft), stacked on #2 and #1. Nothing is merged; `main` is untouched |
| The app and its disk image | `cd app && scripts/build.sh --dmg` writes `build/Okkutsu.app` and `build/Okkutsu-0.3.0-rc.1.dmg`. CI builds both on every push and keeps them with the run for 14 days |
| How to build and test | AGENTS.md ("Build and verify the app"), TESTING.md A-1 to A-9, TOOLING.md |
| Documents | The table in AGENTS.md. Start with CURRENT_STATE.md |
| Decisions | DECISIONS.md, D-001 to D-052 |
| Agents and providers: what works in which mode, and what was checked when | PROVIDERS.md |
| Stage sites: what is listed, what is marked tested and on what record | `app/config/platforms.json`, FEASIBILITY.md ("Results"), TESTING.md ("Sites") |
| Security findings | AUDIT-V0.1.md for v0.1; SECURITY.md for the reviews of Continuity, Vision, the Stage, Motion and Orchestration, and the known risks |
| Measurements | This file, under each version |
| Automated test results | This file ("Verified" under each version) and TESTING.md |
| Checks by hand | TESTING.md A-4 and P-4: mostly still to do, because they need the owner's hands and accounts. The two acceptance runs with the real agents are recorded under v0.2 and v0.3 below |
| What is not supported, and known issues | "Known limits" under each version here, the capability tables in PROVIDERS.md, "Known risks" in SECURITY.md, "Known limits" in ORCHESTRATION.md |
| Going back, and stored formats | "Rollback" under each version here |
| Pictures of the real app | Every self-test run keeps its own, taken of the real window: `app/results/<name>/` on the Mac that ran it, and in the `selftest-results` artifact of each CI run. They are not in the repository, because a run's files hold paths of the machine that made them |
| Real work done by the real agents | "The run with real agents" under v0.3 below (26 of 26: Claude Code built, Okkutsu ran the tests, Grok Build reviewed, the work was staged), and "The acceptance run" under v0.2 below (55 of 58 at the last try: not yet a whole pass) |
| What changed, for people | CHANGELOG.md |
| What to do next | ROADMAP.md ("After v0.3"), and "Needs the owner" under each version here |

## v0.3 Orchestration (in progress, 14 December 2026)

**State: built, reviewed twice by reviewers who had not written it, repaired, and correct on
macOS 26 in CI and on the development Mac, where two whole runs are worked through the real
app with a stand-in agent and the real git. Run once on the development Mac with the real
Claude Code and Grok Build: 26 of 26 (below). Its own gate is met. It is not called 0.3.0
yet, because v0.2's gate, which comes before it, is not (below).** The build is labeled
`0.3.0-rc.1`, a candidate, in the app and on its disk image (D-052).

### Verified

| Check | CI Mac (macOS 26, virtual, no GPU), commit `348ee93` | CI Mac, commit `badc210` | CI Mac, commit `d8215bf` | Development Mac (M5 Max, macOS 27.2), commit `d8215bf` |
|---|---|---|---|---|
| Build, app and disk image | Pass | Pass, with the disk image named `Okkutsu-0.3.0-rc.1.dmg` | Pass | Pass, no compiler warnings; 5.5 MB app, 2.5 MB disk image (2,571,772 bytes) |
| Swift tests | 228 of 230. The two that failed were new tests that were wrong about git, not the code (below) | 231 of 231 | 231 of 231 | 231 of 231 |
| Interface unit tests | 108 of 108 | 108 of 108 | 112 of 112 | 112 of 112 |
| Self-test (TESTING.md A-2), with the stand-in agent | 285 of 285 | 298 of 298, both runs of the orchestration step among them | 299 of 299 | 308 of 308 with the window in front throughout, nothing reported as not checked; all 65 checks of the orchestration step among them |
| Interface process ended on purpose | 17 of 17 | 17 of 17 | 17 of 17 | 17 of 17 |
| Interface in Chromium with a stand-in host (A-5) | 308 of 308 (Linux; not macOS verification) | 311 of 311 (Linux; not macOS verification) | 312 of 312 (Linux; not macOS verification) | — |
| A run with the real agents (TESTING.md A-9) | — | — | — | 26 of 26, once (below) |

The development Mac also built `badc210` earlier the same day: no compiler warnings, the
disk image written (2,561,234 bytes), 108 of 108 interface tests and 231 of 231 Swift tests.
Its self-test gave no result in that round: the Mac's screen was locked, and macOS was
asking whether the newly built app may read the Downloads folder, where that Mac keeps its
copy of the repository ("Known limits"). The Mac's self-test counts more checks than CI's
because CI's virtual Mac shows no motion, and what cannot be seen there is reported as not
checked.

The two tests that failed on `348ee93` each expected something git does not do. One expected
`git status` to run a filter program because a file's size had changed (git does that only
when it must read the file again). The other named a stand-in for Git LFS's `clean` program
alone, on a machine where Git LFS is installed for everyone, and git prefers the `process`
program wherever one is named. Both now test what git does; the code they cover was not
changed. A third count on that run was the same test's clean-up failing after it.

Between the two columns, commit `433c18d` added the self-test's second run and one Swift
test, and both failed once for reasons of their own (230 of 231 Swift tests, self-test 286 of
287, crash run 17 of 17). The Swift test compared git's status after its own helper had
trimmed a leading space away; the work was staged as expected. The self-test's stand-in
agent, told to stay at work, said nothing until it had finished, and Okkutsu calls a task
started only once its agent has shown that it took the message, so two agents were never at
work at once: the app did as it is meant to, the stand-in did not behave as an agent does.
It now shows that it took the turn before it waits. One thing about the app was learned
from it and is in "Known limits": an agent that stays silent after its brief keeps that
brief's sheet waiting, for up to two minutes.

What the self-test's two runs prove on macOS, and what they do not. The stand-in agent
(`app/Tests/fixtures/fake-acp-agent.mjs`) writes files, writes reports and waits when told
to, so everything Okkutsu does around an agent is exercised with the real host and the real
git: working copies made and removed, briefs built and refused, evidence read from git, a
test command run and measured, both loops stopping, two agents working at once in two copies,
the limits held by the host when it is asked for more, changes shown and staged beside the
person's own with no commit, and the person's folder the same before, during and after
(TESTING.md A-8). They say nothing about how Claude Code, Codex or Grok Build read a brief,
whether they write the report file they are asked for, or what a run costs.

Two independent reviews at commit `50ddb21`, before anyone used it: one for security (the
git calls that write, bringing work in, cleaning up, briefs and reports, the limits) and one
for correctness. 18 and 28 findings, 2 critical and 10 high among them. All are repaired in
`348ee93` and `433c18d`, each with a test or a check; SECURITY.md ("Orchestration") says what
was found and TESTING.md (A-8) where each is now checked.

### The run with real agents (the gate for 0.3.0)

**Development Mac, 14 Dec 2026, commit `d8215bf`, `scripts/acceptance.sh run`, once, with the
owner's word: 26 of 26 checks in 53 seconds; the run itself took 44.** Okkutsu's window was
in front throughout, no key or click reached it, and no picture was taken of a covered
window. Claude Code 2.1.346 (a claude.ai plan) and Grok Build 2.0.21 (its own plan) were
used as they are signed in on that Mac; no billing variable was set.

What happened, from the run's own log, its two briefs, the two reports and the repository
afterwards:

1. The run was drafted with the panel's own controls in a throwaway repository: T1, build,
   Claude Code in its own terminal, in a working copy of its own, tests on (`node test.js`);
   T2, review of T1, Grok Build in a conversation. Both agents were allowed with their two
   switches. The start button said "2 tasks. The first brief is shown to you before it is
   sent."
2. T1's brief (1,303 characters) was shown and sent. Claude Code started in the working
   copy, a git worktree on the branch `okkutsu/<run>/t1` beside the throwaway repository,
   with the brief as its first message. It asked whether to trust that folder; the run chose
   "Yes, I trust this folder and its repository" (D-044). It added `power(a, b)` and one
   test, and wrote the report file the brief asked for, in the form asked
   (`STATUS: finished`, the five headings).
3. Okkutsu committed the attempt on the task's branch, read from git that two files had
   changed (`calc.js`, `test.js`), ran `node test.js` itself (exit status 0) and called T1
   done on that, not on the report.
4. T2's brief (2,760 characters) held T1's evidence as Okkutsu measured it, T1's report
   marked as something nobody checked, and the instruction to judge the work itself. Grok
   Build asked once, to write its report file; the run allowed it once, because the file is
   the task's own report inside the working copy (D-044). Its report said
   `VERDICT: approve` and what it had read. Okkutsu recorded "T2 approved T1's work" and
   ended the run: every task done, one attempt each of two allowed.
5. "Review changes" showed six added lines in two files and that they fit `main` cleanly.
   "Stage in my folder" staged them in the throwaway repository: `calc.js` and `test.js`
   staged, no new commit, `node test.js` passing there. The run was cleared, its working
   copy removed and its branch deleted, each with its own button: one branch and one
   worktree were left.

What the run answered in the owner's place, all of it: one question about trusting the
working copy, and one request to write the task's report. It refused nothing because nothing
else was asked. Claude Code asked no question before its edits: it runs in its own "auto
mode" on that Mac, which is the owner's setting, and Okkutsu starts it unmodified.

What this one run does not show: a repair loop with real agents (the review approved at the
first attempt), two real agents at work at the same moment (T2 waited for T1), Codex in a
run, a task that fails its tests, a conflict when bringing in, and what a run costs (neither
agent reported use, and none is shown). Each of these is exercised in the self-test with the
stand-in agent and the real git, on CI and on the development Mac.

### Not verified yet

- More than the one run with real agents above, and the things it did not reach: a repair
  loop, two agents at work at once, Codex, a failed test, a conflict (all exercised with the
  stand-in agent only).
- The cost limit with an agent that reports cost. The stand-in reports none and neither real
  agent did; the rule is unit-tested.
- A repository with Git LFS files in a real run (the rules are tested with a stand-in for
  the LFS program; no real LFS store was used).
- Git older than 2.38, where Okkutsu cannot work out whether changes fit and so brings
  nothing in: known from reading the code, not from a machine with such a git.
- Anything on the target M3 with 16 GB, including what two to four agents at once cost there.
- How the panel reads to a person. That is the owner's to say.

### Known limits

- A working copy is not a sandbox. Agents of a run share the repository and run as the
  person; Okkutsu's promises are about its own steps (what it commits, shows and stages).
- A read-only task is asked, not forced: Okkutsu says afterwards what changed.
- Cost is only what a conversation's agent reports about itself. An agent in its own
  terminal reports none, so a cost limit does nothing for it, and the panel says so.
- At most 12 tasks in a run, 4 agents at once, 5 attempts for a task. One run per project
  at a time.
- A task counts as started when its agent has shown that it took its brief (a first word,
  a first step). An agent in a conversation that says nothing at first keeps the brief's
  sheet open at "Stop waiting" for up to two minutes; the task is then at work, and Okkutsu
  says its agent has not been seen to start yet. Seen in CI with the stand-in agent; the
  real agents answered at once in both acceptance runs.
- A brief's "do not run any command" is a request to the agent, not a control. What an agent
  may do without asking is decided by its own permission mode, which is the person's setting
  in that agent. In the v0.2 acceptance run Claude Code, in its "auto mode", said it had run
  `git status`, `git diff` and `cat` before editing.
- The app is signed ad hoc, so for every new build macOS asks once whether Okkutsu may read
  a protected folder (Downloads, Documents, Desktop) when a project or a test file is in
  one. Only the person can answer it. A build signed with a Developer ID is asked once, not
  once per build.
- Bringing in stages changes; it never commits, and a conflict is named, not resolved.
- A repository that names filter programs of its own gets no working copies; one that names
  a merge program is not merged by Okkutsu. Both are said in the panel.
- Without git, one agent at a time in the folder itself.
- The rest are in ORCHESTRATION.md ("Known limits") and SECURITY.md ("Known risks").

### Needs the owner

1. In Settings, Agents: which agents a run may start. None is allowed until the owner says.
2. A look at the Agents panel, and whether it reads as it should.
3. Anything on the target M3 with 16 GB.

### Rollback

A run is kept in one file per project, in an `orchestration` folder beside Okkutsu's
settings; an earlier build ignores it. Working copies are ordinary git worktrees under
`~/.okkutsu/worktrees/`, on branches named `okkutsu/…`: `git worktree list` shows them and
`git worktree remove` takes one away. Nothing else that is stored changed.

## v0.2.1 Orbital Motion (in progress, 14 December 2026)

**State: built, correct on macOS 26 in CI, and built, tested and measured on the development
Mac. The one finding from that Mac (the working arc's cost, below) is repaired and was
measured again there: it now costs about what an idle shell costs. Its own gate is met.** It is not
called 0.2.1 yet, because v0.2's gate (below) comes first and is not.

### Verified

| Check | CI Mac (macOS 26, virtual, no GPU), commit `5fb0aed` | Development Mac (M5 Max, macOS 27.2), commit `5fb0aed` |
|---|---|---|
| Build, app and disk image | Pass | Pass, no compiler warnings; 4.8 MB app, 2.2 MB disk image |
| Swift tests | 207 of 207 | 207 of 207 |
| Interface unit tests | 76 of 76 | 76 of 76 |
| Self-test (TESTING.md A-2) | 233 of 233. Its Mac shows no motion, so the orbit's checks were reported as not checked there | 242 of 242 with the window in front throughout. An earlier run the same morning, with another app in front for most of it: 233 of 234 (below) |
| Interface process ended on purpose | 17 of 17 | 17 of 17 |
| Interface in Chromium with a stand-in host (A-5) | 234 of 234 (Linux; not macOS verification) | — |

The Swift and C written without a compiler (the Stage view's fade, Low Power Mode,
`test.load`) compiled as written, on both. `test.load` found WebKit's two processes on both.

The run with another app in front failed one check and passed three without showing
anything: the orbit stood still because the window was not in front, which the check counted
as a failure, and three checks of easing were satisfied by nothing having eased. That was the
self-test's fault, not the app's, and is repaired: motion that is off because the window is
not in front is now reported as not checked, never as passed or failed.

Independent review, by a reviewer who had not written it, with scripts of its own in Chromium:
nothing that leaves can still be reached, and nothing about the Stage's boundary changed. It
found that terminal text moved and faded with its pane, and seven smaller faults; all are
repaired, each with a check (D-046, CHANGELOG.md).

### Measurements (development Mac, 1440 by 900 window, on battery, the window in front)

Shares are of one processor core, over two and a half to three seconds, for the app's own
process, WebKit's process for the interface, and WebKit's GPU process.

| | v0.1.1 / v0.2 | v0.2.1 |
|---|---|---|
| Launchpad left alone: drawings of the orbit | 10 a second | 10 a second, none with the display |
| Launchpad left alone: load | about 6 % in all | 6.3 % in all (host 0.7, interface 2.5, GPU 3.1) |
| Orbit answering a moving pointer | (it did not) | 60 drawings a second, each 0.46 ms of script (worst 2 ms); the display's frames 17 ms apart, worst 18 ms; 32 % in all (host 2.7, interface 11.8, GPU 17.6), for as long as the pointer moves |
| One shell idle | host 1.4, interface 1.3, GPU 0.3 | host 0.9, interface 1.4, GPU 0.3 |
| Keystroke echo, median / p95 | 1 ms / 2 to 4 ms | 1 ms / 4 ms |
| Keystroke echo while the layout eases | — | median 0 ms, p95 1 ms, worst 1 ms |
| The same change made as a cut | — | median 1 ms, p95 1 ms, worst 2 ms |
| The display while the layout eases | — | 58 frames a second, worst gap 25 ms (the same while it cuts) |
| Throughput | 16.7 to 21.3 MB/s | 19.6 and 20.9 MB/s |
| Interface boot | 218 to 309 ms | 239 and 324 ms |
| An agent's working arc turning in a tab | not measured before | **16 % in all** (host 3.7, interface 7.2, GPU 4.9) |

The last row is a finding. The arc is as old as v0.1 and had never been measured; it was a
group turning inside a drawing, which WebKit paints again on every frame. A sixth of a core
for as long as an agent works is too much for a 16-point glyph. It is now a layer of its own
that only turns, which the compositor can do without painting; the browser checks hold its
structure.

**Measured again on the development Mac, commit `d8215bf`, the window in front: 3.1 % in all
(host 1.2, interface 1.4, GPU 0.5), against 3.1 % for one idle shell in the same run (host
1.0, interface 1.7, GPU 0.4).** A second run there the same day (commit `b898598`) read
3.7 % for the arc (host 1.2, interface 2.1, GPU 0.4) against 3.1 % idle. A working agent's
arc now costs about what standing still costs: at most half a point of a core more.
The rest of that run, to compare with the column above: the Launchpad left alone drew its
orbit 10 times a second for 7.0 % in all (host 1.5, interface 2.3, GPU 3.2); the orbit
answering a pointer drew 60 times a second, 0.61 ms of script each (worst 1 ms), the
display's frames 17 ms apart (worst 18 ms), for 31.2 % in all (host 2.8, interface 11.0, GPU
17.4); keystroke echo median 1 ms, p95 2 ms, worst 4 ms; while the layout eased median 1 ms,
p95 1 ms, worst 1 ms, at 57.8 frames a second (worst gap 25 ms); as a cut median 0 ms, p95
1 ms, at 58.8 frames a second; throughput 20.1 MB/s; interface boot 318 ms; back at the
prompt 0.13 s after Control-C in a flood.

The orbit answering a pointer costs a third of a core while the pointer moves over it, and
returns to its calm pace within two seconds of the pointer resting or leaving. In Low Power
Mode it does not answer at all.

### Not verified yet

- Reduced motion and Low Power Mode as the system reports them, by a person changing the
  system setting. The run sets Okkutsu's own Motion setting; neither system setting was on.
- Anything on the target M3 with 16 GB.
- How it feels. That is the owner's to say.

Settled on the development Mac: the style sheet of the tree things fade in does load in
WebKit (a closed panel was counted fading there, out of the page), and the Stage's own view
faded in three times in three while the layout eased and never when it cut.

### Known limits

- A conversation's pane is not eased when the layout changes: it would wrap its text again
  at every width on the way.
- The Stage's own view fades in where it lands and is not moved with the layout; while the
  layout eases, the space it will fill is empty for a quarter of a second.
- The orbit answers the pointer only on the Launchpad, and not in Low Power Mode.
- Docking and floating the Stage by dragging follow the hand and are not eased.

### Rollback

No stored format changed. Going back to a v0.2 build needs nothing.

## v0.2 Unification (in progress, 14 December 2026)

**State: built, and correct on macOS 26 in CI with a stand-in agent. It builds and passes its
self-test on the development Mac. Run there three times with the real agents; the last try
passed 55 of 58 checks, with the real switch, handoff and picture all working, and one thing
never reached: returning to a closed conversation. So it is not called 0.2.0 and not called
done.** The tree is labeled a candidate (`0.3.0-rc.1`, D-052) until the acceptance run below
has passed whole.

### Verified

| Check | CI Mac (macOS 26, virtual, no GPU), commit `928aaa3` | Development Mac (M5 Max, macOS 27.2), commit `928aaa3` |
|---|---|---|
| Build, app | Pass | Pass (4.7 MB app, no compiler warnings) |
| Swift tests | 202 of 202 | 192 of 195. The three that failed are one test, and the fault was the test's: its stand-in "codex" loses to a real Codex on a login shell's PATH. The test now uses a name no real program has |
| Interface unit tests | 67 of 67 | 67 of 67 |
| Self-test (TESTING.md A-2), with the stand-in agent | 221 of 221 | 208 of 208, four runs (the thirteen checks added since were not in that commit) |
| Interface process ended on purpose | 17 of 17 | 17 of 17 |
| Interface in Chromium with a stand-in host (A-5) | 191 of 191 (Linux; not macOS verification) | — |

On three of the Mac's runs the summary still ended as failed, for one reason: another app on
that Mac came to the front two seconds after Okkutsu and stayed there, so the run's pictures
were taken of a covered window. Every check passed; the pictures of those runs are not
evidence of how the window looks.

Measured on the development Mac in that round (self-test, 1440 by 900 window): keystroke echo
median 1 ms and p95 2 to 4 ms; terminal throughput 16.7 to 21.3 MB/s; interface boot 218 to
309 ms; Control-C during a flood back at the prompt in 0.13 s. These are in line with v0.1.1
(below): v0.2 did not make the terminal slower.

Both columns are the commit with the repairs after the Stage's security review (below). The
Mac's column is its second round, with the window in sight throughout: every snapshot was of
a visible window. Its first round, on commit `b1e3fd5`, is in TESTING.md.

The sites run of that round (`--test-sites`, signed out, muted, no clicks) is in TESTING.md
("Sites"). It also settled two open points: a page in the Stage is offered no screen sharing
(`navigator.mediaDevices` does not exist there), and a page that is not https does not load in
the Stage at all. Since then the Stage says so in its own words when an address the person
asked for does not load.

What the stand-in agent proves and what it does not: `app/Tests/fixtures/fake-acp-agent.mjs`
speaks the Agent Client Protocol as published, so the connection, the Switch, a Unified
conversation, a handoff and an image block are exercised end to end inside the app. It says
nothing about how Grok Build, Claude Code or Codex really answer. That is the acceptance run.

Security reviews of their own, each by a reviewer who had not written the code: Continuity
(repaired in commit `2309a09`), Vision (repaired in commit `e6c8cbd`), and the Stage's sites,
profiles and windows. The Stage's review found no way from a page to the terminal side and no
mixing of profiles. It found that a page could make the Stage show another site's name, that
a page could outlive a change of profile with nothing refusing its loads, that signing out
left the open page open, and smaller things; all are repaired (D-045, SECURITY.md), and the
repairs pass in CI and on the development Mac (the table above).

### Not verified yet (all of it needs the development Mac)

- Returning to a closed Grok Build conversation with the real program, since the repair
  after the second try. The third try never pressed "Return to it" (below).
- How the real agents read `@path` in a first message, and a pasted picture's path.
- A real screenshot by `⌘V`, a drag from Finder, "Copy Image" from a browser.
- The Stage's sites other than YouTube's watch page. Two signed-out looks on the Mac
  (TESTING.md A-2, "Sites"): in the second, with the window in sight, YouTube Shorts and
  TikTok's and Twitch's own pages each played a video that paused, muted, was held and was
  released as asked. The first look had not shown that, so no further "tested" mark is set on
  one clean run; a third run decides. Signing in anywhere, Spotify playing, and two accounts
  in two profiles need the owner's own accounts (TESTING.md P-4).
- Every measurement. CI's numbers (keystroke echo p95 5 ms, interface boot 3.8 s on a virtual
  Mac without a GPU) show only that nothing broke; they are not the app's speed.

### The acceptance run (the gate for 0.2.0)

In a throwaway git repository on the development Mac, with Grok Build in Unified Mode and
Claude Code in Native Mode: open the project, choose models and effort, do a real coding task,
switch agents with an approved handoff, continue the task, return to the first agent's session,
paste a screenshot, play something in the Stage, get Smart Focus notices, and then break things
on purpose: an agent that fails to start, a sign-in that has expired. Modified files and the
workspace must survive all of it. Results will be recorded here.

**First try, development Mac, 14 Dec 2026, commit `928aaa3`: not finished, so not counted.**
What it did before it was cut short, read from its pictures, Grok Build's own log and the
repository: both agents were found signed in on plans; Grok Build 2.0.21 started in Unified
Mode with its default model and a reasoning level; it read both files, asked before each edit
(the tab said "needs you", Smart Focus paused the Stage), added `multiply` and its test, and
the tests passed; the pasted picture was taken ("Grok Build received the image."); the
handoff to Claude Code was approved and Claude Code 2.1.346 started in Native Mode with the
model chosen in the Switch. Two things then stopped it. The Mac was in use: a key press
reached the app and stopped Grok Build's turn about the picture, and later the app was quit
from its menu, so no results file was written. And Claude Code's question about trusting a
folder no longer has numbered answers and starts on "No, exit"; the run looked for
"1. Yes", found none and rightly pressed nothing, so Claude Code was never given the task
(none of that plan was used). Since then: the run reads an agent's question whatever its
layout and moves to the plain "yes" before confirming (D-044, amended), and a run that is
quit writes what it had found.

**Second try, development Mac, 14 Dec 2026, commit `1c4adda`: ran to the end in 2 minutes
17 seconds, 56 of 60 checks. Not yet the gate.** No key or click reached the app, there were
no interface errors and no rejected messages. What passed, with the real programs: both
agents found signed in on plans; Grok Build 2.0.21 in Unified Mode with `grok-4.7` and Low,
both shown live in the composer; its two edits asked for and allowed once each, `multiply`
and its test written, the tab and Smart Focus saying "needs you"; the picture taken and
"received" said; the handoff approved (1,742 characters, "the working folder was the same
after the switch as when you approved it") and Claude Code 2.1.346 started in Native Mode
with it as its first message; the run chose "Yes, I trust this folder" at Claude Code's
question; Claude Code added `divide` with a test for dividing by zero; `node test.js`
passes with both agents' work, one commit, nothing stashed; the closed conversation was
offered as "Return to it"; an agent ended as it starts and a missing sign-in were both
recovered from, with the other sessions, the files and the history as they were. Claude
Code ran in its own "auto mode", which is the owner's setting there: Okkutsu starts it
unmodified, so it asked no question before its edits.

The four that failed, in two groups:

- **Returning to the Grok Build conversation two seconds after closing it (two checks).**
  Grok Build refused to reopen it ("Invalid request"; its own log says the conversation was
  still held by another process, the one Okkutsu had just told to end), and Okkutsu started a
  new conversation and said so. That was a fault in Okkutsu: a person can do the same. Fixed
  after this run: a conversation this app closed a moment ago is asked for again, a second
  apart, for up to ten seconds before it is given up (`UnifiedSession`, three tests with the
  stand-in agent, which can now hold a conversation the same way).
- **The window was out of sight for all but the first nine seconds (two checks).** A video
  was put in full screen on another desktop; a window there cannot be seen whatever its
  level, WebKit stops drawing in it and pauses what plays in it. So the picture sent to Grok
  Build showed an earlier moment without the code in it (Grok Build read what was there), and
  the Stage's video was paused. Not a fault in the app. The run now follows to the desktop in
  front where macOS allows it, and waits for its window to be in sight before it takes that
  picture; if it never is, no picture is sent and the check says why.

**Third try, development Mac, 14 Dec 2026, commit `d8215bf`: ran to the end in 73 seconds,
55 of 58 checks. Not yet the gate.** The window was in front and in sight throughout, no key
or click reached the app, and every picture was of a visible window. With the real programs:
all three agents found signed in on plans, no billing variable set; Grok Build 2.0.21 in
Unified Mode with `grok-4.7`; its two edits asked for and allowed once each (the requests
named `calc.js` and `test.js` by their whole paths inside the throwaway repository);
`multiply` and its test written; the picture taken and "Grok Build received the image."
said, with nothing held afterwards; the handoff approved (1,742 characters, "The working
folder was the same after the switch as when you approved it.") and Claude Code 2.1.346
started in Native Mode with it; the run chose "Yes, I trust this folder" at Claude Code's
question; Claude Code added `divide` and its test, and its tab went from "needs you" to
working to done; `node test.js` passes with both agents' work, nothing committed; Smart
Focus notices came from both agents; an agent ended as it starts and a missing sign-in were
both recovered from with the other sessions as they were.

The three that failed, in two groups, and neither a fault in the app:

- **"Return to it" was looked for too early (two checks), so returning was never tried.**
  The project's panel says "Reading the project…" until git has answered. The run opened
  the panel, waited a fixed 300 ms and read an empty list; it pressed nothing and waited
  fifteen seconds for a conversation that could not come. The run's three later pictures
  all show the panel with Grok Build's row offering "Return to it". The fault was the
  run's. It now waits for the list, and says what the panel showed if it is not there. The
  repair of the second try's fault (asking Grok Build again for up to ten seconds) is
  therefore still unproven with the real program.
- **Grok Build read one letter of the code wrong (one check).** The code was `OKKRPAE9`;
  Grok Build answered `OKXRPAE9`. The five random characters, which are in no text it was
  given, were all right, so the picture itself was read. The picture the run sent was not a
  fair one: the run's own pictures have one pixel to a point, 1440 by 900, half of what a
  screenshot on that Mac holds, with letters 11 pixels tall. The run now sends a picture
  with every pixel the display has for the window, as a screenshot is, and counts the code
  as read when at most one of its eight characters was taken for another, writing down
  which it was (D-044).

One thing to know from Claude Code's own words in this run: asked to run no command, it
said it had run `git status`, `git diff` and `cat` before editing. It runs in its own "auto
mode" on that Mac, the owner's setting. Okkutsu starts an agent unmodified and does not
decide what it may do without asking.

The next run needs about three minutes with nothing in full screen, and the owner's word.

### Known limits

- Claude Code and Codex run in Native Mode only (PROVIDERS.md, D-027). Their model and effort
  are set when the session starts.
- Only YouTube's watch page has Stage controls and Smart Focus quieting. The other eight sites
  load and give a notice only, until a recorded run on a Mac proves more (D-041).
- A site that signs in through another company's window ("Continue with…") cannot do that in
  the Stage, because the Stage opens no windows (D-043). The site's own email or phone form
  is the way to sign in inside the Stage where the site offers one (not yet tried on a Mac);
  otherwise the page opens in the browser, outside Okkutsu, and that does not sign the Stage
  in.
- Whether Spotify plays protected audio in the Stage is unknown until it is tried on a Mac.
  Nothing is done to get around it if it does not (D-041).
- A handoff carries a short, checked summary, not the first agent's conversation (CONTINUITY.md).

## v0.1.1 (13 December 2026)

**State: ready as a local build. Not ready for public release** (signing and the items under
"Needs the owner").

### Verified

| Check | Development Mac (M5 Max, 48 GB, macOS 27.2) | CI Mac (macOS 26, virtual, no GPU) |
|---|---|---|
| Build, app and disk image | Pass. App 2.9 MB, disk image 1.5 MB, no compiler warnings | Pass |
| Swift tests | 53 of 53 | 53 of 53 |
| Interface unit tests | 33 of 33 | 33 of 33 |
| Self-test (TESTING.md A-2) | 72 of 72, no interface errors, no rejected messages | 71 of 71 (one check became a recorded number in between) |
| Interface process ended on purpose | 11 of 11: same shells, layout, grid and focus back | 11 of 11 |
| Restore across two launches | 2 of 2, then 5 of 5 | not run |
| The v0.1 descriptor leak, with the new test on the old code | Fails as it should: 4 of 40 left open, three runs | Fails as it should: 2 of 40 |
| Interface in Chromium with a stand-in host (A-5) | — | 28 of 28 (Linux; not macOS verification) |

The development Mac ran commit `cb6637b` plus three small fixes that are in the branch since.

### Measurements (development Mac, v0.1.1 against v0.1)

| | v0.1 | v0.1.1 |
|---|---|---|
| Interface boot | 209 to 315 ms | 227 ms |
| Keystroke echo, median / p95 | 1 ms / 3 to 5 ms | 1 ms / 2 to 4 ms |
| Throughput, 9.4 MB through the PTY and the terminal | 8.7 to 18.5 MB/s | 18.5 and 19.6 MB/s |
| Launchpad idle, in front: GPU process | 82.0 % CPU, 313 MB | 3.3 % CPU, 219 MB |
| Launchpad idle, in front: web content | 3.4 %, 89 MB | 3.8 %, 91 MB |
| Launchpad idle, in front: host | 0.5 %, 26 MB | 4.5 %, 26 MB |
| Launchpad idle, in front: all three | 86 % of a core, 432 MB | 11.6 % of a core, 340 MB |
| Launchpad idle, another app in front | not measured | 0.0 % in every process, 131 MB |
| One shell idle, in front | not measured | host 1.4 %, web content 1.3 %, GPU 0.3 %; 536 MB (GPU process 387 MB) |
| One shell idle, another app in front | not measured | 175 MB (GPU process 33 MB) |
| Three seconds of `yes` | not measured (no flow control) | reading paused, backlog 46 KB at the sample, host memory +1 MB, Control-C to prompt 0.13 s |
| Open descriptors, one shell | not measured | 54, and 56 after 20 s |

Flow control cost nothing measurable in throughput or latency. The Launchpad's idle load fell by
about seven times in this first measurement.

**Corrected 14 Dec 2026.** Measured again on the finished v0.1.1 build (the run with 71 of 71
below), the idle Launchpad in front was at about 6 % of a core in all, with the host at 0.6 %:
about fourteen times less than v0.1. The 11.6 % and the host's 4.5 % in the table did not
repeat; the sentence that stood here, that the host's share had risen because of the orbit's
canvas updates, was wrong and is withdrawn. The per-process split of the second measurement
was not kept, so the table keeps the first one, marked by this note. The orbit is still looked
at again with Orbital Motion (v0.2.1), which reworks it.

**Final check of v0.1.1 on the development Mac (13 Dec 2026).** Self-test 71 of 71, keystroke
echo p95 3 ms, throughput 18.5 MB/s, interface boot 315 ms. Disk image
`Okkutsu-0.1.1.dmg`, SHA-256 `8bf9c8fd36958c25b5f2e74e0d2548ad247fe525fa64da4fbe9b8f1bcbf742bf`
(a local build; nothing was published).

Not measured yet: video playing, an agent working with video playing, the floating Stage, many
sessions, repeated project switching, a session of several hours, GPU utilization. Nothing was
measured on the target M3 with 16 GB.

### Known limits

- Scrollback older than the last 512 KB of a session is lost if the interface's process dies.
- The VoiceOver change (terminal contents readable) has not been checked by a person.
- Agents are recognised by program name (AUDIT-V0.1.md A-16).
- The app is signed ad hoc: another Mac shows the Gatekeeper warning on first launch
  (TESTING.md A-1 has the steps). Nothing in the build weakens Gatekeeper.
- CI names GitHub's actions by version tag; pin them to commit hashes before a public release.

### Needs the owner

1. An Apple Developer account for Developer ID signing and notarization.
2. A run on the target M3 / 16 GB, and the hands-on checks in TESTING.md A-4 (VoiceOver, signed-in
   YouTube and Instagram in the Stage, the floating Stage over a full-screen app).
3. Merging: v0.1.1 is stacked on the v0.1 pull request; `main` is untouched.
4. GitHub's default branch is still the design branch (D-002).

### Rollback

v0.1.1 changes no stored format: `settings.json` and `state.json` are read and written as in
v0.1, so going back to a v0.1 build needs nothing.
