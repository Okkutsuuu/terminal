# Current state

One page for whoever picks this up next, person or agent. Updated 14 December 2026.

## Where the code is

- Working branch: `claude/project-thread-zzyu4e`, stacked on `feat/v0.1-app` (pull request #2),
  which is stacked on `phase0/feasibility` (pull request #1). `main` holds only the design commit.
  Nothing is merged without the owner.
- Version in the tree: **0.3.0-rc.1** (`app/config/branding.json`): a candidate, labeled as
  one, holding v0.2, v0.2.1 and v0.3. It becomes 0.3.0 when their three gates have passed
  (D-052, RELEASE-READINESS.md). **Two of the three have: v0.2.1's and v0.3's. v0.2's has
  not: its acceptance run stands at 55 of 58.**

## What works, and how sure we are

- v0.1 (terminals, workspaces, Launchpad, Stage, Smart Focus, palette, Settings): verified on the
  development Mac and, since v0.1.1, on macOS 26 in CI on every push.
- v0.1.1 stabilization: done and verified. See RELEASE-READINESS.md for the table and the
  measurements, AUDIT-V0.1.md for what was found.

## In flight

**v0.2 Unification** (ROADMAP.md). Read PROVIDERS.md and D-027 to D-031 before touching agents,
CONTINUITY.md and D-032 to D-037 before touching project context, git reading or handoffs,
D-038 to D-040 and SECURITY.md ("Pictures") before touching pictures, D-041 to D-043 and D-045
before touching the Stage's sites, profiles, windows or what it says about a page.

| Part | State |
|---|---|
| Agent connection layer (`ACPConnection`, `UnifiedSession`, `LineDiff`) | Done. Swift tests with a stand-in agent (`app/Tests/fixtures/fake-acp-agent.mjs`) pass in CI |
| Agent catalog as data (`app/config/agents.json`), agent checks (`AgentProbe`: version, sign-in, billing, models) | Done, in CI. Not yet run against the real agents on the development Mac |
| Unified conversations in the host (`UnifiedHost`) and the bridge messages | Done, in CI |
| The Switch (`web/js/switch.js`, `switchmodel.js`) and the conversation view (`web/js/unified.js`, `markdown.js`) | Written and wired in. Unit tests and the browser harness pass; the self-test drives both with the stand-in agent and passes in CI on macOS |
| Continuity (project context, reading git, handoff with consent, the switching transaction; CONTINUITY.md) | Built and passing in CI, then reviewed for security on its own and repaired (D-033, D-034, D-035 amended; D-037); the repairs pass in CI on macOS. Not yet run with real agents on the development Mac |
| Vision (pictures: paste, drop, choose, previews, looking, removing; image blocks in a conversation, a private file and its path in a terminal; D-038 to D-040) | Built, reviewed for security on its own (no critical finding; one high, three medium and eight low, all repaired) and passing in CI on macOS: 181 XCTest cases, self-test 184 of 184. The picture helper gives back only pixels and the host writes every file. Not yet tried with a real screenshot, Finder or real agents on the development Mac |
| Stage (nine sites with honest "tested" flags, profiles for more than one account, no windows, a page in the browser said to be outside; D-041 to D-043) | Built and passing in CI on macOS (commit 198a1b5): 195 XCTest cases, self-test 208 of 208, crash run 17 of 17; the browser harness passes 178 checks. The self-test proves on macOS that two profiles keep separate storage, that a removed profile's store is gone from WebKit's list while the app runs, that a page's own window is refused and said, and that Main is untouched. Only YouTube's watch page is marked tested; a first signed-out look at Shorts, TikTok and Twitch on the development Mac earned no further mark (TESTING.md A-2, "Sites"), and signing in anywhere is still to try (P-4). It then had a security review of its own: no way from a page to the terminal side, no mixing of profiles; what it did find (a page able to make the Stage show another site's name, a page outliving a change of profile, sign-out leaving the page open, and smaller things) is repaired (D-045), with unit tests, browser checks and self-test checks added. The repairs pass in CI on macOS (commit `928aaa3`: 202 XCTest cases, self-test 221 of 221, crash run 17 of 17) and in the browser harness (191 checks) |
| First round on the development Mac (commit `b1e3fd5`) | Done, 14 Dec: build passes, interface tests 67 of 67, self-test 208 of 208 four times, crash run 17 of 17, measurements in line with v0.1.1. Swift tests 192 of 195: one test was wrong on a Mac that has the real Codex, fixed since. Another app on that Mac kept covering the test window, so that round's pictures are not evidence. All three agents are signed in there with plans, none by key (RELEASE-READINESS.md, TESTING.md) |
| Second round on the development Mac (commit `928aaa3`) | Done, 14 Dec, window in sight: build passes with no warnings, Swift tests 202 of 202, interface tests 67 of 67, self-test 221 of 221 (plain and with `--test-sites`), crash run 17 of 17. Shorts, TikTok and Twitch each played, paused, muted and were held signed out; one clean run is not yet a "tested" mark (TESTING.md) |
| Acceptance run on the development Mac with Grok Build (Unified) and Claude Code (Native) | Run twice (RELEASE-READINESS.md). The first was cut short. The second (commit `1c4adda`) ran to the end untouched in 2 minutes 17 seconds: 56 of 60. Both agents did real work in the throwaway repository, the handoff and Claude Code's trust question worked, the failures on purpose were recovered from. Two checks failed on a fault since fixed (Grok Build refuses a conversation asked for again seconds after it was closed; Okkutsu now asks again for up to ten seconds), two because a full-screen video on another desktop kept the window out of sight. The fix is green in CI (commit `80fb51f`). A third run (commit `d8215bf`, the owner's word, window in sight throughout) ended in 73 seconds: 55 of 58. The switch, the handoff, the picture's arrival and the failures on purpose all passed with the real programs. The three that failed were the run's own faults, not the app's: it looked for "Return to it" 300 ms after opening the project's panel, before the list was drawn, so returning was never tried (two checks); and Grok Build read one letter of the code wrong off a picture with half the pixels of a screenshot (one check). Both are repaired in the run. **Next: run it once more when the owner says so, about three minutes, the Mac left alone and nothing in full screen.** The build stays a candidate until it passes (D-052) |

**v0.2.1 Orbital Motion** (ROADMAP.md, DESIGN.md 12, D-046). Read those two and SECURITY.md
("Motion") before touching `web/js/motion.js`, `orbit.js`, the layout code in `main.js` or
`StageHost.set`.

| Part | State |
|---|---|
| The orbit that answers, what arrives and leaves, layout that eases, appearance, Low Power Mode | Done. 76 interface tests and 235 browser checks pass. Reviewed independently and repaired |
| Build server (commit `5fb0aed`) | Compiles; 207 Swift tests, self-test 233 of 233, crash run 17 of 17 |
| Development Mac (commit `5fb0aed`) | Builds with no warnings, disk image made, 207 Swift tests, self-test 242 of 242 with the window in front, crash run 17 of 17. Measurements in RELEASE-READINESS.md: the orbit left alone costs what it did, keys are as fast while the layout eases |
| The working arc's cost (16 % of a core while an agent works, found by that round) | Repaired: the arc is a layer of its own. Measured again on the development Mac (commit `d8215bf`): 3.1 % in all, the same as one idle shell in that run. **v0.2.1's own gate is met**; it is named after v0.2's |

**v0.3 Orchestration** (ROADMAP.md, ORCHESTRATION.md, D-047 to D-051). Read ORCHESTRATION.md
and SECURITY.md ("Orchestration") before touching `Orchestration.swift`, `GitWork.swift`,
`OrchestrationHost.swift`, `web/js/orchmodel.js` or `web/js/orchestration.js`.

| Part | State |
|---|---|
| The rules of a run (`web/js/orchmodel.js`): tasks, order, limits, both loops, what waits for the person | Done. 32 unit tests |
| Git that writes (`GitWork`): working copies, committing to a copy's own branch, looking, bringing in by `read-tree`, removing | Done. 22 XCTest cases with the real git, each checking that the person's folder is as it was |
| The host (`OrchestrationHost`): briefs by token, report files per attempt, evidence from git, the test command, the limits counted by the host | Done |
| The Agents panel (`web/js/orchestration.js`) and the control in the bar | Done. Browser checks, small window included |
| Safeguards: agents a run may start (none by default, Settings), agents at once, attempts, reading each brief, a reported-cost pause | Done |
| Two independent reviews at commit `50ddb21` (security; correctness): 18 and 28 findings, 2 critical and 10 high | All repaired in `348ee93` and `433c18d`, each with a test (TESTING.md A-8). Do not repeat the reviews unless that code changes materially |
| CI on macOS | Green at commit `d8215bf`: builds with the disk image, 231 XCTest cases, self-test 299 of 299 (both runs of the orchestration step), crash run 17 of 17, 112 interface tests. The browser harness passes 312 checks |
| Development Mac (commit `d8215bf`) | Done, 14 Dec: builds with no warnings, disk image made (2.5 MB), 231 Swift tests, 112 interface tests, self-test 308 of 308 with the window in front (all 65 checks of the orchestration step), crash run 17 of 17 |
| A run with the real agents (`scripts/acceptance.sh run`, TESTING.md A-9, D-044) | **Done once, with the owner's word, on the development Mac (commit `d8215bf`): 26 of 26.** Claude Code built in a working copy of its own and wrote its report as asked, Okkutsu ran the tests, Grok Build reviewed and approved, the work was staged and never committed, the run cleaned up. **v0.3's own gate is met** (RELEASE-READINESS.md says what one run does not show) |

## How to resume

1. Read AGENTS.md, then this file, then PROGRESS.md.
   The one gate still open is v0.2's: its acceptance run with the real agents has not
   passed whole (55 of 58 at the third try, see above), and returning to a closed Grok Build
   conversation has not been tried with the real program since its repair. Known gaps beside
   it: how the real agents treat `@path` in a first message, and a pasted image path, is
   unchecked (SECURITY.md, PROVIDERS.md); no site but YouTube's watch page has earned a
   "tested" mark. When v0.2's run passes, the label becomes 0.3.0 (D-052): set it in
   `app/config/branding.json` and `ShellEnvironment.version`, and build the disk image again.
2. `cd app && scripts/build.sh && npm test && swift test && scripts/selftest.sh` on a Mac; or push
   and read the CI run. Without a Mac, `npm test` and `npm run check` cover the interface only.
3. Three places can verify things, and they are not equal: the development Mac (real screen, GPU,
   signed-in agents: the only place measurements and agent checks count), CI (correctness on
   macOS), Chromium with a stand-in host (interface logic only).

## Waiting on the owner

One thing waits for a word from the owner, because it uses the owner's plans with the real
agents and needs the Mac left alone: v0.2's acceptance run once more (`scripts/acceptance.sh`,
about three minutes). On that Mac every new build is also asked by macOS, once, whether it
may read the Downloads folder (the repository is kept there); only the owner can answer it,
and a self-test behind a locked screen waits at it for ever (TESTING.md, A-1). Everything
else is listed in RELEASE-READINESS.md under "Needs the owner" and blocks nothing.
