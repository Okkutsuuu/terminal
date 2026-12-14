# Progress

Read this first when picking up the work (after CURRENT_STATE.md, which is shorter). Last updated
14 December 2026.

## Where things stand

**v0.1.1 is done** on `claude/project-thread-zzyu4e` (stacked on `feat/v0.1-app`): v0.1 was
audited ([AUDIT-V0.1.md](AUDIT-V0.1.md)), its defects fixed, and the result verified on the
development Mac and on macOS 26 in CI ([RELEASE-READINESS.md](RELEASE-READINESS.md)).
**v0.2 Unification is in progress** ([ROADMAP.md](ROADMAP.md)).

| Area | State |
|---|---|
| Repository | `main` from the design commit; Phase 0 in PR #1; v0.1 in PR #2; v0.1.1 stacked on it. CI on every push |
| Terminal | Verified: login shell, typing, output, resize, find, splits, close confirmation; echo p95 2 to 4 ms, 18.5 to 19.6 MB/s. Since v0.1.1: flow control, sessions survive a crash of the interface, last output kept, a paste cannot end itself |
| Workspaces | Verified: Launchpad, opening a workspace, tabs, palette, closing the last workspace, restore across two launches (D-014). Built, not checked automatically: `⌘1`–`⌘9` |
| Presence and Smart Focus | Verified with OSC 7501 from the test's own shell: notice, announcement, media quieted and released. Real agents verified in Phase 0 |
| Stage | Verified: docked, floating, 80-column rule, chip, overlays covering it, isolation from the page's world, microphone refused. YouTube pause, mute, suspension verified signed out. Since v0.2: nine sites listed, profiles for more than one account, no windows opened, a page in the browser said to be outside (D-041 to D-043), and the site named from the page that has arrived (D-045). Not verified: every site but YouTube, signing in anywhere, floating over full-screen apps |
| Settings | Verified: all eight sections open and the dark appearance applies. Built, not checked automatically: shortcut rebinding, privacy actions |
| Agents | Claude Code, Codex, Grok Build and OpenCode are recognised when installed. Grok Build was added in v0.1.1 |
| v0.2 so far | The Switch, Native and Unified Mode (Grok Build over the Agent Client Protocol; Claude Code and Codex stay in Native Mode by their providers' terms, PROVIDERS.md), Continuity with the safe switch (CONTINUITY.md), Vision (pictures by paste, drop or file panel; D-038 to D-040), and the Stage's sites and profiles (D-041 to D-043). All of it verified in CI on macOS with a stand-in agent (commit 198a1b5: 195 XCTest cases, self-test 208 of 208, crash run 17 of 17). Continuity, Vision and the Stage each had a security review of their own, repaired (the Stage's repairs, D-045, are the newest and have not been through CI or the Mac yet). First round on the development Mac, 14 Dec: builds, self-test 208 of 208, measurements in line with v0.1.1. Not yet verified with real agents there |
| Brand | The owner's sleeping-cat logo is the app icon and the in-app mark (D-021) |
| v0.2.1 so far | Orbital Motion: the orbit answers the pointer and the agent being chosen, things arrive and leave, layout eases without moving terminal text, all of it off under reduced motion (D-046). 76 interface tests and 234 browser checks pass; reviewed independently and repaired. Not yet compiled or measured on macOS |
| Packaging | `scripts/build.sh` builds the app and, with `--dmg`, a disk image, from the lock file. Ad-hoc signed; not notarized |

## Next

1. v0.2 Unification, what is left: the acceptance run with Grok Build and Claude Code
   (`scripts/acceptance.sh`) on the development Mac, once more: about three minutes, the Mac
   left alone and nothing in full screen. Its second try ran to the end with 56 of 60
   (RELEASE-READINESS.md): the fault it found (returning to a Grok Build conversation seconds
   after closing it) is fixed and tested with the stand-in agent, and the other two checks
   needed the window in sight. The version number moves to 0.2.0 only after a whole pass.
   Signed-in checks of the Stage's sites need the owner's accounts and are kept for the end
   (TESTING.md P-4).
2. v0.2.1 Orbital Motion (DESIGN.md 12, D-046): built, reviewed, repaired, green in CI and
   measured on the development Mac (RELEASE-READINESS.md). Left: measure the working arc
   again there now that it is a layer of its own (it cost 16 % of a core), then the version
   number and the disk image.
3. v0.3 Orchestration: designed (ORCHESTRATION.md), being built.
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
