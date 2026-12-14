# Progress

Read this first when picking up the work (after CURRENT_STATE.md, which is shorter). Last updated
14 December 2026.

## Where things stand

**v0.1.1 is done** on `claude/project-thread-zzyu4e` (stacked on `feat/v0.1-app`): v0.1 was
audited ([AUDIT-V0.1.md](AUDIT-V0.1.md)), its defects fixed, and the result verified on the
development Mac and on macOS 26 in CI ([RELEASE-READINESS.md](RELEASE-READINESS.md)).
**v0.2 Unification, v0.2.1 Orbital Motion and v0.3 Orchestration are built** on the same
branch, each waiting for its last step on the development Mac ([ROADMAP.md](ROADMAP.md),
"Next" below).

| Area | State |
|---|---|
| Repository | `main` from the design commit; Phase 0 in PR #1; v0.1 in PR #2; v0.1.1 stacked on it. CI on every push |
| Terminal | Verified: login shell, typing, output, resize, find, splits, close confirmation; echo p95 2 to 4 ms, 18.5 to 19.6 MB/s. Since v0.1.1: flow control, sessions survive a crash of the interface, last output kept, a paste cannot end itself |
| Workspaces | Verified: Launchpad, opening a workspace, tabs, palette, closing the last workspace, restore across two launches (D-014). Built, not checked automatically: `⌘1`–`⌘9` |
| Presence and Smart Focus | Verified with OSC 7501 from the test's own shell: notice, announcement, media quieted and released. Real agents verified in Phase 0 |
| Stage | Verified: docked, floating, 80-column rule, chip, overlays covering it, isolation from the page's world, microphone refused. YouTube pause, mute, suspension verified signed out. Since v0.2: nine sites listed, profiles for more than one account, no windows opened, a page in the browser said to be outside (D-041 to D-043), and the site named from the page that has arrived (D-045). Not verified: every site but YouTube, signing in anywhere, floating over full-screen apps |
| Settings | Verified: all eight sections open and the dark appearance applies. Built, not checked automatically: shortcut rebinding, privacy actions |
| Agents | Claude Code, Codex, Grok Build and OpenCode are recognised when installed. Grok Build was added in v0.1.1 |
| v0.2 so far | The Switch, Native and Unified Mode (Grok Build over the Agent Client Protocol; Claude Code and Codex stay in Native Mode by their providers' terms, PROVIDERS.md), Continuity with the safe switch (CONTINUITY.md), Vision (pictures by paste, drop or file panel; D-038 to D-040), and the Stage's sites and profiles (D-041 to D-043). All of it verified in CI on macOS with a stand-in agent, and on the development Mac (commit `928aaa3`: 202 XCTest cases, self-test 221 of 221, crash run 17 of 17, measurements in line with v0.1.1). Continuity, Vision and the Stage each had a security review of their own, repaired. With the real agents there: the acceptance run reached 56 of 60, its faults are fixed, and it has not yet passed whole |
| Brand | The owner's sleeping-cat logo is the app icon and the in-app mark (D-021) |
| v0.2.1 so far | Orbital Motion: the orbit answers the pointer and the agent being chosen, things arrive and leave, layout eases without moving terminal text, all of it off under reduced motion (D-046). Reviewed independently and repaired; green in CI; built, tested and measured on the development Mac (self-test 242 of 242). The working arc's cost found there is repaired and not yet measured again |
| v0.3 so far | Orchestration: a run of tasks the person writes, a working copy per task, briefs read before they are sent, evidence from git and the tests, bounded loops, changes shown and staged, limits counted by the host (ORCHESTRATION.md, D-047 to D-051). Reviewed twice independently and repaired. In CI on macOS the self-test works two whole runs with a stand-in agent and the real git. Not yet on the development Mac, not yet with real agents |
| Packaging | `scripts/build.sh` builds the app and, with `--dmg`, a disk image, from the lock file. Ad-hoc signed; not notarized |

## Next

1. v0.2 Unification, what is left: the acceptance run with Grok Build and Claude Code
   (`scripts/acceptance.sh`) on the development Mac, once more: about three minutes, the Mac
   left alone and nothing in full screen. Its second try ran to the end with 56 of 60
   (RELEASE-READINESS.md): the fault it found (returning to a Grok Build conversation seconds
   after closing it) is fixed and tested with the stand-in agent, and the other two checks
   needed the window in sight. The build stays a candidate (`0.3.0-rc.1`, D-052) until a
   whole pass.
   Signed-in checks of the Stage's sites need the owner's accounts and are kept for the end
   (TESTING.md P-4).
2. v0.2.1 Orbital Motion (DESIGN.md 12, D-046): built, reviewed, repaired, green in CI and
   measured on the development Mac (RELEASE-READINESS.md). Left: measure the working arc
   again there now that it is a layer of its own (it cost 16 % of a core).
3. v0.3 Orchestration: built, reviewed twice, repaired (ORCHESTRATION.md, TESTING.md A-8).
   Left: a round on the development Mac (build, Swift tests, the self-test's two runs on a
   real screen, the crash run, the candidate's disk image), then the run with the real agents
   (`scripts/acceptance.sh run`, TESTING.md A-9: written, tried against the stand-in host,
   never yet run on a Mac) once the owner says so. When the three gates have passed the
   label becomes 0.3.0.
4. Owner, whenever convenient: the list in RELEASE-READINESS.md, "Needs the owner".

## Notes for whoever continues

- Run the self-test after any change near layout, the Stage or Smart Focus; it catches what unit
  tests cannot (TESTING.md, A-2). Keep its window visible: covered windows stop drawing (D-020).
- A self-test check that reads the screen must read the screen (`tail(s, rows)`), not the last few
  buffer lines: after `clear` those are blank. Two checks were wrong that way in v0.1.1.
- The Swift compiler is only on a Mac or in CI. CI puts compiler errors, test failures and the
  self-test's numbers on the run as annotations.
- `--test-sites` needs a normal network; a slow one leaves YouTube's player unstarted.
- Agent TUIs write their own config. Okkutsu never edits agent configuration in v0.1 (D-017).
- Results under `app/results/` and `spikes/host/results/` contain personal paths; they are
  git-ignored.
- The secret filter's rules are run by Apple's pattern engine, which is not the one a browser
  or Node has. A rule it cannot read finds nothing, silently: `ContinuityTests` checks that
  every rule compiles and that the longest sendable text is filtered whole. Change a rule only
  with that test in CI.
- Anything that reads a repository goes through `Git.read`. Do not add a git call beside it:
  the safeguards (D-033) live there.
- A picture someone gave Okkutsu is opened only by `ImageWorker` (D-038). Do not decode one
  with `NSImage` or ImageIO in the host, or in the interface's page, however convenient. The
  self-test draws its own picture; that is making one, not opening one.
- A Stage platform's "tested" flags are set by hand from a recorded run on a Mac, and a test
  fails until the record is added beside the flag (D-041). Do not turn one on because WebKit's
  pause "should" work there.
- Another Stage profile is another web view (D-042). Anything that holds on to the Stage's web
  view across a change of profile keeps the old store in use and stops it being removed.
- Never show or decide anything from the Stage web view's own `url`: it names a page that may
  never arrive. Use `StageController.currentURL` and `place` (D-045).
- A login shell on macOS reorders the PATH (`path_helper`). A test that puts a stand-in
  program first on the PATH must give it a name no real program has.
- The bar, tabs, Launchpad and Stage column are drawn again from nothing on every change. An
  animation put on such an element starts over at every drawing unless it goes through
  `mark` in `web/js/motion.js`, which carries it on. `render()` is deferred by a turn, so a
  check that reads a class has to wait about 30 ms first.
- Anything that closes leaves through `fadeAway` (D-046), which takes it out of the page
  first. Do not fade a panel in place: its buttons would still work.
- Do not ease a sheet's `left` or `top`, fade a sheet, or put a transition on anything behind
  terminal text. Terminal text must not move (DESIGN.md 12, rule 2); the browser checks fail
  if it does.
- The Stage's native view only fades in. Do not move or resize it in steps.
- Something that turns or moves for as long as a state lasts must be a layer of its own that
  only transforms (the working arc). A part of a drawing that animates is painted again on
  every frame: the arc cost a sixth of a core that way.
- A self-test check of motion must tell "nothing moved because the window was not in front"
  from a result: report it as not checked (`motion_launchpad`, `motion_workspace`).
- Vision says "received" only from `UnifiedSession`'s own sign that the agent took the turn,
  and never says "attached" for a terminal (D-039). Keep new wording inside those two rules.
- Anything that asks git to change something goes through `GitWork` (D-048), as anything
  that reads goes through `Git.read`. Never add `git merge`, `checkout`, `reset`, `stash` or
  `push` to it: bringing work in is `read-tree` so that no merge setting is obeyed.
- Git facts that cost a CI round each to learn. Git starts a filter's `process` program in
  place of `clean` and `smudge` wherever one is named, at any level of its settings, and an
  empty `process` line switches the whole filter off. A machine with Git LFS installed for
  everyone names one. `git status` runs a clean filter only when it must read a file again:
  a changed size alone does not make it. `read-tree -m -u HEAD <tree>` keeps what is already
  staged and is in neither, which is why two working copies can be brought in in turn.
- A run's limits are checked in the host from the host's own count (D-051). A new way to
  start an agent for a run must pass `OrchestrationHost.refusal`, or the limits are only the
  interface's word.
- A report file's name is told only in its attempt's brief (D-049). Do not put it anywhere
  another agent can read it, and do not read a report from any other name.
- The self-test starts only the stand-in agent. A step that would start a real one uses the
  owner's plans: that belongs in `scripts/acceptance.sh`, which runs only when asked.
- Never leave a raw invisible or direction-changing character in a source file, even in a
  test of them: write it as an escape, and check the file afterwards.
