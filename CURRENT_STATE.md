# Current state

One page for whoever picks this up next, person or agent. Updated 19 December 2026.

## Where the code is

- Working branch since 19 December: `claude/project-thread-nveubp`, the polish of 0.3.0,
  stacked on `claude/project-thread-aay4yc`. "In flight" below says what it holds.
- The 0.3.0 that met its gates: `claude/project-thread-aay4yc`, in draft pull request #4 against
  `feat/v0.1-app`. It holds everything of `claude/project-thread-zzyu4e` (draft pull request
  #3, which it supersedes) and the commits since. `feat/v0.1-app` is pull request #2, stacked
  on `phase0/feasibility` (pull request #1). `main` holds only the design commit. Nothing is
  merged without the owner.
- Version in the tree: **0.3.0** (`app/config/branding.json`, since commit `8cdc859`). It
  holds v0.2, v0.2.1 and v0.3, and all three gates have passed on the development Mac
  (D-052, RELEASE-READINESS.md): v0.2's acceptance run with the real agents (62 of 62, at its
  fourth try), v0.2.1's working arc measured again, and v0.3's run of two tasks with the real
  agents (26 of 26). The disk image is `Okkutsu-0.3.0.dmg`, signed ad hoc and not notarized.

## In flight: 0.3.0, polished (19 December 2026)

The owner used 0.3.0 and asked for it to be made ready to release before anything is built
on it: a new look with the feel of ontivum.com, a Launchpad that does things, a Stage that
reads like a browser, the black block in the terminal gone. Okkutsu is to stand beside Warp
and Ghostty as a terminal, not beside chat applications.

| Part | State |
|---|---|
| The look (DESIGN.md 21, D-053): `web/js/tokens.js`, `web/css/app.css` rewritten, every screen redrawn | Done in the interface. 339 browser checks and 123 unit tests pass; every screen looked at in both appearances in Chromium. Pictures sent to the owner, whose verdict is open. Not seen in WebKit on a Mac |
| The Launchpad: composer, board, recent projects, agent rail, the figure (`launchpad.js`, `ask.js`, `board.js`, `orbit.js`) | Done; unit tests and browser checks (the composer from the first key to the agent's first message). A typed first message (D-055) reaches the host as `ask` on `spawn`; the host's cleaning of it has XCTest cases, its `spawn` branch no test on macOS |
| The Stage: back, forward, reload, address (`stageui.js`, `Stage.swift`) | Interface done and checked in the browser. The Swift compiles and the self-test still passes with it; no test on macOS presses back, forward or reload |
| The black block (D-054) | Fixed in `tokens.js`; unit tests; seen fixed in Chromium with the DOM renderer. Not seen with WebGL on a Mac |
| `⇧⌘U` to the session that needs you; a tab's own name (`⇧⌘I` or a double click); shift-return as a new line in an agent's terminal | Done in the interface; browser checks for the name. The menu item and its enabling compile in CI. Shift-return needs a Mac and a real agent |
| Swift touched: `App.swift` (`ask`, `files.choose`, Stage history, window colour, menu enabling), `Agents.swift` (`typedFirstMessage`), `Stage.swift` (history, flat media), `FloatingStage.swift` (colours), `Menus.swift`, `Settings.swift` (themes), `AgentCatalogTests.swift` | Written without a compiler, then CI on macOS at commit `e3c083b`: it compiles, 234 XCTest cases pass, self-test 302 of 302, crash run 17 of 17. What that proves: it builds, the new unit tests pass, and nothing that worked broke. What it does not: the new paths themselves (`ask` on `spawn`, the file panel, the Stage's history, the window's colours) run in no test on macOS |
| `web/js/selftest.js` | The headline check follows the new Launchpad. Two new steps: the Stage's back, forward and reload on a page of the run's own, and the Launchpad's composer into a conversation with the stand-in agent. A check that the three typefaces load from the bundle. 323 of 323 in CI on macOS at commit `7b70580` |
| `Sources/CPTY/cpty.c`, `PTYSession.swift` | A session's start that the system refuses is asked for again, three more times at most, and its reason is kept (`PTYSession.lastSpawnRefusal`). One of 42 starts failed once in CI at `eebdfbf` with nothing to say why; the cause is not known. Builds and passes in CI at `9f42e8b` |
| Development Mac | Commit `f60b85a`: builds with no compiler warnings (the four linker search-path warnings only); the disk image made, 2,555,239 bytes, SHA-256 `efa2367b3a5ac9fd40b47ccdb3fbc3bac6f36ab6919ad7b3279bbeca6e80e41b`; the bundle holds the two Hanken Grotesk and two Fragment Mono files and the four licences; its signature verifies; 123 interface tests and 234 Swift tests pass. That build is installed in Applications there, with the owner's approval, for the owner to try; the 0.3.0 that met its gates is in the Trash. No self-test of it yet. The clone there is checked out at that commit; the disk image of the 0.3.0 that met its gates is kept beside the new one as `Okkutsu-0.3.0-gates.dmg` |

## What works, and how sure we are

- v0.1 (terminals, workspaces, Launchpad, Stage, Smart Focus, palette, Settings): verified on the
  development Mac and, since v0.1.1, on macOS 26 in CI on every push.
- v0.1.1 stabilization: done and verified. See RELEASE-READINESS.md for the table and the
  measurements, AUDIT-V0.1.md for what was found.
- v0.2, v0.2.1 and v0.3: built, reviewed and repaired. Green in CI on macOS (commit
  `0ca4dca`: 232 XCTest cases, self-test 302 of 302, crash run 17 of 17, 114 interface tests)
  and on the development Mac (commit `0ca4dca`: builds with no warnings, the disk image
  verified, 232 Swift and 114 interface tests, the copy installed from the disk image 311 of
  311 in the self-test). Each met its gate there. The tables below say part by part what is
  proven and what is not.

**v0.2 Unification** (ROADMAP.md). Read PROVIDERS.md and D-027 to D-031 before touching agents,
CONTINUITY.md and D-032 to D-037 before touching project context, git reading or handoffs,
D-038 to D-040 and SECURITY.md ("Pictures") before touching pictures, D-041 to D-043 and D-045
before touching the Stage's sites, profiles, windows or what it says about a page.

| Part | State |
|---|---|
| Agent connection layer (`ACPConnection`, `UnifiedSession`, `LineDiff`) | Done. Swift tests with a stand-in agent (`app/Tests/fixtures/fake-acp-agent.mjs`) pass in CI. Used with the real Grok Build in every acceptance run on the development Mac |
| Agent catalog as data (`app/config/agents.json`), agent checks (`AgentProbe`: version, sign-in, billing, models) | Done, in CI, and inside the app on the development Mac in every acceptance run: Claude Code 2.1.346, Codex 0.177.1 and Grok Build 2.0.21 found with their versions, signed in on plans, no billing variable set. Grok Build's Stop in a conversation is declared "partly", because no run has tried it with the real program |
| Unified conversations in the host (`UnifiedHost`) and the bridge messages | Done, in CI |
| The Switch (`web/js/switch.js`, `switchmodel.js`) and the conversation view (`web/js/unified.js`, `markdown.js`) | Written and wired in. Unit tests and the browser harness pass; the self-test drives both with the stand-in agent in CI on macOS, and the acceptance run with the real Grok Build and Claude Code on the development Mac |
| Continuity (project context, reading git, handoff with consent, the switching transaction; CONTINUITY.md) | Built and passing in CI, then reviewed for security on its own and repaired (D-033, D-034, D-035 amended; D-037); the repairs pass in CI on macOS. In each acceptance run from the second on, a handoff from the real Grok Build to the real Claude Code was approved, checked against git ("The working folder was the same after the switch as when you approved it.") and given to Claude Code as its first message |
| Vision (pictures: paste, drop, choose, previews, looking, removing; image blocks in a conversation, a private file and its path in a terminal; D-038 to D-040) | Built, reviewed for security on its own (no critical finding; one high, three medium and eight low, all repaired) and passing in CI on macOS. The picture helper gives back only pixels and the host writes every file. With the real Grok Build on the development Mac, a picture with every pixel the display has was received and read: in the fourth acceptance run seven of the eight letters of a code exactly, and one W taken for an M, which the run allows (D-044). Not yet tried: a real screenshot by `⌘V` from the clipboard, a drag from the Finder |
| Stage (nine sites with honest "tested" flags, profiles for more than one account, no windows, a page in the browser said to be outside; D-041 to D-043) | Built and passing in CI on macOS (commit 198a1b5): 195 XCTest cases, self-test 208 of 208, crash run 17 of 17; the browser harness passes 178 checks. The self-test proves on macOS that two profiles keep separate storage, that a removed profile's store is gone from WebKit's list while the app runs, that a page's own window is refused and said, and that Main is untouched. Only YouTube's watch page is marked tested; a first signed-out look at Shorts, TikTok and Twitch on the development Mac earned no further mark (TESTING.md A-2, "Sites"), and signing in anywhere is still to try (P-4). It then had a security review of its own: no way from a page to the terminal side, no mixing of profiles; what it did find (a page able to make the Stage show another site's name, a page outliving a change of profile, sign-out leaving the page open, and smaller things) is repaired (D-045), with unit tests, browser checks and self-test checks added. The repairs pass in CI on macOS (commit `928aaa3`: 202 XCTest cases, self-test 221 of 221, crash run 17 of 17) and in the browser harness (191 checks) |
| First round on the development Mac (commit `b1e3fd5`) | Done, 14 Dec: build passes, interface tests 67 of 67, self-test 208 of 208 four times, crash run 17 of 17, measurements in line with v0.1.1. Swift tests 192 of 195: one test was wrong on a Mac that has the real Codex, fixed since. Another app on that Mac kept covering the test window, so that round's pictures are not evidence. All three agents are signed in there with plans, none by key (RELEASE-READINESS.md, TESTING.md) |
| Second round on the development Mac (commit `928aaa3`) | Done, 14 Dec, window in sight: build passes with no warnings, Swift tests 202 of 202, interface tests 67 of 67, self-test 221 of 221 (plain and with `--test-sites`), crash run 17 of 17. Shorts, TikTok and Twitch each played, paused, muted and were held signed out; one clean run is not yet a "tested" mark (TESTING.md) |
| Acceptance run on the development Mac with Grok Build (Unified) and Claude Code (Native) | **Passed whole at the fourth try, 14 Dec (commit `b898598`, the owner's word): 62 of 62 checks in 64 seconds**, the window in front throughout, no key or click. With the real programs: the Switch, a real task by Grok Build with its two edits allowed once each, a picture read by Grok Build, an approved handoff to Claude Code, which carried the task on, returning to the closed Grok Build conversation (loaded from Grok Build's own record; asked what it had added, it said `multiply`), Smart Focus notices from both agents, and an agent that fails to start and a missing sign-in, both recovered from. The first try was cut short, the second ended at 56 of 60 and the third at 55 of 58; what failed there is repaired (RELEASE-READINESS.md). Not shown by it: an edit question from Claude Code (it ran in its own "auto mode", the owner's setting), Stop in a Grok Build conversation, Codex. **v0.2's gate is met** |

**v0.2.1 Orbital Motion** (ROADMAP.md, DESIGN.md 12, D-046). Read those two and SECURITY.md
("Motion") before touching `web/js/motion.js`, `orbit.js`, the layout code in `main.js` or
`StageHost.set`.

| Part | State |
|---|---|
| The orbit that answers, what arrives and leaves, layout that eases, appearance, Low Power Mode | Done. 76 interface tests and 235 browser checks pass. Reviewed independently and repaired |
| Build server (commit `5fb0aed`) | Compiles; 207 Swift tests, self-test 233 of 233, crash run 17 of 17 |
| Development Mac (commit `5fb0aed`) | Builds with no warnings, disk image made, 207 Swift tests, self-test 242 of 242 with the window in front, crash run 17 of 17. Measurements in RELEASE-READINESS.md: the orbit left alone costs what it did, keys are as fast while the layout eases |
| The working arc's cost (16 % of a core while an agent works, found by that round) | Repaired: the arc is a layer of its own. Measured again on the development Mac (commit `d8215bf`): 3.1 % in all, the same as one idle shell in that run. **v0.2.1's gate is met** |

**v0.3 Orchestration** (ROADMAP.md, ORCHESTRATION.md, D-047 to D-051). Read ORCHESTRATION.md
and SECURITY.md ("Orchestration") before touching `Orchestration.swift`, `GitWork.swift`,
`OrchestrationHost.swift`, `web/js/orchmodel.js` or `web/js/orchestration.js`.

| Part | State |
|---|---|
| The rules of a run (`web/js/orchmodel.js`): tasks, order, limits, both loops, what waits for the person | Done. 32 unit tests |
| Git that writes (`GitWork`): working copies, committing to a copy's own branch, looking, bringing in by `read-tree`, removing | Done. XCTest cases with the real git (`OrchestrationTests`, TESTING.md A-8), each git case checking that the person's folder is as it was |
| The host (`OrchestrationHost`): briefs by token, report files per attempt, evidence from git, the test command, the limits counted by the host | Done |
| The Agents panel (`web/js/orchestration.js`) and the control in the bar | Done. Browser checks, small window included |
| Safeguards: agents a run may start (none by default, Settings), agents at once, attempts, reading each brief, a reported-cost pause | Done |
| Two independent reviews at commit `50ddb21` (security; correctness): 18 and 28 findings, 2 critical and 10 high | All repaired in `348ee93` and `433c18d`, each with a test (TESTING.md A-8). Do not repeat the reviews unless that code changes materially |
| CI on macOS | Green at commit `0ca4dca`: builds with the disk image, 232 XCTest cases, self-test 302 of 302 (both runs of the orchestration step among them), crash run 17 of 17, 114 interface tests. The browser harness passes 312 checks |
| Development Mac | Commit `d8215bf`, 14 Dec: builds with no warnings, disk image made (2.5 MB), 231 Swift tests, 112 interface tests, self-test 308 of 308 with the window in front (all 65 checks of the orchestration step), crash run 17 of 17. Commit `b898598`: builds with no warnings, 114 interface tests, self-test 311 of 311. Commit `0ca4dca`, the release: builds with no warnings, the 0.3.0 disk image verified (signed ad hoc, not notarized), 232 Swift tests, 114 interface tests, the copy installed from the disk image 311 of 311 in the self-test, three times. Its round at `8cdc859` found a second working copy refused in a place named through `/private`, repaired in `0ca4dca` with a test; the last self-test made both copies in such a place |
| A run with the real agents (`scripts/acceptance.sh run`, TESTING.md A-9, D-044) | **Done once, with the owner's word, on the development Mac (commit `d8215bf`): 26 of 26.** Claude Code built in a working copy of its own and wrote its report as asked, Okkutsu ran the tests, Grok Build reviewed and approved, the work was staged and never committed, the run cleaned up. **v0.3's gate is met** (RELEASE-READINESS.md says what one run does not show) |

## How to resume

0. The polish is in flight (above), in draft pull request #5 against
   `claude/project-thread-aay4yc`. CI is green for it (commit `7b70580`), it builds on the
   development Mac, and the build of `f60b85a` is installed there for the owner to try.
   Its next step is the owner's word on the look, the self-test there, and what no test
   reaches
   (RELEASE-READINESS.md, "0.3.0, polished").
1. Read AGENTS.md, then this file, then PROGRESS.md. Every gate up to 0.3.0 is met; what
   comes next is the owner's to choose (ROADMAP.md, "After v0.3"), and a build ahead of its
   gates is labeled a candidate (D-052). Still unproven with the real programs: how they
   treat `@path` in a first message and a pasted picture's path (SECURITY.md, PROVIDERS.md);
   a real screenshot from the clipboard and a drag from the Finder; Stop in a Grok Build
   conversation; a repair loop, two agents at work at once, and Codex in a run; every Stage
   site but YouTube's watch page, and signing in on any. Nothing has run on the target M3
   with 16 GB.
2. `cd app && scripts/build.sh && npm test && swift test && scripts/selftest.sh` on a Mac; or push
   and read the CI run. Without a Mac, `npm test` and `npm run check` cover the interface only.
3. Three places can verify things, and they are not equal: the development Mac (real screen, GPU,
   signed-in agents: the only place measurements and agent checks count), CI (correctness on
   macOS), Chromium with a stand-in host (interface logic only).

## Waiting on the owner

Whether the new look (DESIGN.md 21) is the one, in light, in dark or in both: pictures were
sent on 19 December. Then the merge and release decision. The pull requests are stacked (#1, #2, then
#4, which supersedes #3), nothing is merged, and the disk image is published
nowhere. Nothing else blocks. The checks by hand (TESTING.md A-4, P-3) and the signed-in
checks of the Stage's sites (P-4) need the owner's hands and accounts; RELEASE-READINESS.md
lists them under "Needs the owner". On the development Mac every new build is asked by macOS,
once, whether it may read the Downloads folder (the repository is kept there); only the owner
can answer it, and a self-test behind a locked screen waits at it for ever (TESTING.md, A-1).
