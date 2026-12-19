# Progress

Read this first when picking up the work (after CURRENT_STATE.md, which is shorter). Last updated
19 December 2026.

## Where things stand

**v0.1.1 is done**: v0.1 was audited ([AUDIT-V0.1.md](AUDIT-V0.1.md)), its defects fixed, and
the result verified on the development Mac and on macOS 26 in CI
([RELEASE-READINESS.md](RELEASE-READINESS.md)). **v0.2 Unification, v0.2.1 Orbital Motion and
v0.3 Orchestration are built and have met their gates** on the development Mac: v0.2's
acceptance run with the real agents passed 62 of 62 at its fourth try, v0.2.1's working arc
was measured again (3.1 % of a core in all), and a run of two tasks with the real agents
passed 26 of 26. So the tree is labeled `0.3.0` (D-052). It is on `claude/project-thread-aay4yc`
(stacked on `feat/v0.1-app`), in draft pull request #4, which supersedes #3.
Nothing is merged or released until the owner says so ("Next" below).

**Since 19 December 0.3.0 is being polished for release** on `claude/project-thread-nveubp`
(stacked on the branch above): the owner asked for a new look with the feel of ontivum.com,
a Launchpad that does things, a Stage that reads like a browser, and the black block in the
terminal gone. The row "0.3.0, polished" below says where that stands.

| Area | State |
|---|---|
| Repository | `main` from the design commit; Phase 0 in PR #1; v0.1 in PR #2; v0.1.1 to 0.3.0 stacked on it in PR #4, which supersedes #3. CI on every push |
| Terminal | Verified: login shell, typing, output, resize, find, splits, close confirmation; echo p95 2 to 4 ms, 18.5 to 19.6 MB/s. Since v0.1.1: flow control, sessions survive a crash of the interface, last output kept, a paste cannot end itself |
| Workspaces | Verified: Launchpad, opening a workspace, tabs, palette, closing the last workspace, restore across two launches (D-014). Built, not checked automatically: `⌘1`–`⌘9` |
| Presence and Smart Focus | Verified with OSC 7501 from the test's own shell: notice, announcement, media quieted and released. Real agents verified in Phase 0 |
| Stage | Verified: docked, floating, 80-column rule, chip, overlays covering it, isolation from the page's world, microphone refused. YouTube pause, mute, suspension verified signed out. Since v0.2: nine sites listed, profiles for more than one account, no windows opened, a page in the browser said to be outside (D-041 to D-043), and the site named from the page that has arrived (D-045). Not verified: every site but YouTube, signing in anywhere, floating over full-screen apps |
| Settings | Verified: all eight sections open and the dark appearance applies. Built, not checked automatically: shortcut rebinding, privacy actions |
| Agents | Claude Code, Codex, Grok Build and OpenCode are recognised when installed. Grok Build was added in v0.1.1 |
| v0.2 | The Switch, Native and Unified Mode (Grok Build over the Agent Client Protocol; Claude Code and Codex stay in Native Mode by their providers' terms, PROVIDERS.md), Continuity with the safe switch (CONTINUITY.md), Vision (pictures by paste, drop or file panel; D-038 to D-040), and the Stage's sites and profiles (D-041 to D-043). All of it verified in CI on macOS with a stand-in agent, and on the development Mac (commit `928aaa3`: 202 XCTest cases, self-test 221 of 221, crash run 17 of 17, measurements in line with v0.1.1). Continuity, Vision and the Stage each had a security review of their own, repaired. With the real agents there the acceptance run reached 56 of 60, then 55 of 58, and with what failed repaired it passed whole at the fourth try (commit `b898598`): 62 of 62. The switch, the handoff, the picture and returning to a closed conversation work with the real programs (RELEASE-READINESS.md) |
| Brand | The owner's sleeping-cat logo is the app icon and the in-app mark (D-021) |
| v0.2.1 | Orbital Motion: the orbit answers the pointer and the agent being chosen, things arrive and leave, layout eases without moving terminal text, all of it off under reduced motion (D-046). Reviewed independently and repaired; green in CI; built, tested and measured on the development Mac (self-test 242 of 242, later 311 of 311 with everything since). The working arc's cost found there is repaired and measured again: 3.1 % of a core in all, what an idle shell costs |
| v0.3 | Orchestration: a run of tasks the person writes, a working copy per task, briefs read before they are sent, evidence from git and the tests, bounded loops, changes shown and staged, limits counted by the host (ORCHESTRATION.md, D-047 to D-051). Reviewed twice independently and repaired. In CI on macOS and on the development Mac the self-test works two whole runs with a stand-in agent and the real git (311 of 311 there; last at commit `0ca4dca`, with the copy installed from the disk image). Run once with the real Claude Code and Grok Build on the development Mac: 26 of 26 (RELEASE-READINESS.md) |
| 0.3.0, polished | A new look (DESIGN.md 21, D-053): one typeface, hairlines, words for controls, one blue; light and dark. The Launchpad has a composer that starts an agent with what is typed (D-055), a board of sessions, recent projects and a rail of agents. The Stage has back, forward, reload and an address. The black block behind dim and inverse terminal text is fixed (D-054). `⇧⌘U` goes to the session that needs you; a tab can be renamed; shift-return in an agent's terminal is a new line. Verified in Chromium with a stand-in host (123 unit tests, 339 browser checks, every screen looked at in both appearances) and in CI on macOS (commit `e3c083b`: builds, 234 XCTest cases, self-test 302 of 302, crash run 17 of 17). Since commit `9f42e8b` the self-test in CI also goes through the Stage's back, forward and reload and through the composer into a conversation, and since `7b70580` it checks that the typefaces load: 323 of 323. Built on the development Mac (commit `f60b85a`: no compiler warnings, the disk image made, 123 interface and 234 Swift tests) and installed there for the owner to try; no self-test of it there yet (RELEASE-READINESS.md) |
| Packaging | `scripts/build.sh` builds the app and, with `--dmg`, the disk image `Okkutsu-0.3.0.dmg`, from the lock file. Ad-hoc signed; not notarized. Built from commit `0ca4dca` on the development Mac, verified, and the app installed from it passed the self-test (RELEASE-READINESS.md, "What is handed over") |

## Next

First, the polish of 19 December (above, draft pull request #5): the owner is trying the
build installed on the development Mac. Then the self-test of that build there, and what only a Mac can show
(RELEASE-READINESS.md, "0.3.0, polished", "Not verified yet"). The owner has been sent
pictures of the new look and has not yet said that it is the one.

Nothing after 0.3.0 is planned work until the owner says so. ROADMAP.md, "After v0.3", lists
what would do most for a person using it, in order. In short:

1. The owner's decision on merging and releasing 0.3.0. The pull requests are stacked (#1,
   #2, #4), `main` holds only the design commit, and GitHub's default branch is
   still the design branch.
2. What only a Mac and the owner can finish: the target M3 with 16 GB, the checks by hand
   (TESTING.md A-4, P-3), the signed-in checks of the Stage's sites (P-4), and more runs with
   the real agents than the ones that passed: a repair loop, two agents at work at once,
   Codex in a run, Stop in a Grok Build conversation. RELEASE-READINESS.md lists them under
   "Needs the owner" and "Not verified yet".
3. Signing and notarization with a Developer ID, so the disk image opens on another Mac
   without the Gatekeeper steps and macOS stops asking about a protected folder with every
   new build.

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
- A check that reads something a panel shows must wait for the thing, not for a time. The
  project's panel says "Reading the project…" until git has answered; the acceptance run
  once read its list after a fixed 300 ms, found it empty and never tried what it was there
  to try.
- The self-test's pictures have one pixel to a point. A picture that an agent is to read
  is taken with `real: true` (`test.snap`): every pixel the display has, as a screenshot.
- On a Mac that keeps the repository in Downloads, Documents or Desktop, macOS asks once per
  build whether the app may read that folder. Only the person answers it. Unlock the Mac
  before a self-test, or it waits at that question for ever.
- Never leave a raw invisible or direction-changing character in a source file, even in a
  test of them: write it as an escape, and check the file afterwards.
- The look is section 21 of DESIGN.md. Before adding a control, read its "Controls": a word
  before an icon, a hairline before a box, and the blue only for what is live, chosen or
  waiting. A new colour, radius, shadow or fill is a change to the design, which is the
  owner's.
- Pictures of the interface taken in headless Chromium at two pixels to a point do not show
  the terminal's WebGL drawing; a script that takes them must switch the engine to its DOM
  renderer first. The checks themselves run with WebGL as shipped.
- `scripts/build.sh` installs the packages whenever `package-lock.json` is newer than
  `node_modules/.package-lock.json`. Before `f60b85a` it looked only for xterm.js, so a
  checkout with an older `node_modules` built without packages added since. CI never sees
  that: it starts clean. A change to the packages is worth one build on a Mac that has the
  old ones.
- WebKit keeps a page made from a string (`loadHTMLString`) out of a web view's history:
  there is nothing to go back to from it, and a step a script takes there adds no entry. A
  page given as the answer to a request (`loadSimulatedRequest`) is kept. The self-test's
  history step uses the second; asking for either again goes to the network.
- `PTYLeakTests` failed once in CI (commit `eebdfbf`, one of two runs): one of 42 sessions
  did not start. A refused start is asked for again since `9f42e8b`, and the test writes
  the system's reason to its log (`note: a session's start was asked for again after …`).
  If it shows up again, that line says what the cause was.
- A CI job's log can be read with `gh api repos/<owner>/<repo>/actions/jobs/<id>/logs`.
- ontivum.com cannot be reached from the cloud containers. What was read of it, on the
  development Mac, is in `app/results/ref-ontivum/` there (not committed).
