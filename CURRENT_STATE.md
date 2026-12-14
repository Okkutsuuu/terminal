# Current state

One page for whoever picks this up next, person or agent. Updated 14 December 2026.

## Where the code is

- Working branch: `claude/project-thread-zzyu4e`, stacked on `feat/v0.1-app` (pull request #2),
  which is stacked on `phase0/feasibility` (pull request #1). `main` holds only the design commit.
  Nothing is merged without the owner.
- Version in the tree: **0.1.1** (`app/config/branding.json`).

## What works, and how sure we are

- v0.1 (terminals, workspaces, Launchpad, Stage, Smart Focus, palette, Settings): verified on the
  development Mac and, since v0.1.1, on macOS 26 in CI on every push.
- v0.1.1 stabilization: done and verified. See RELEASE-READINESS.md for the table and the
  measurements, AUDIT-V0.1.md for what was found.

## In flight

**v0.2 Unification** (ROADMAP.md). Read PROVIDERS.md and D-027 to D-031 before touching agents,
CONTINUITY.md and D-032 to D-037 before touching project context, git reading or handoffs,
D-038 to D-040 and SECURITY.md ("Pictures") before touching pictures.

| Part | State |
|---|---|
| Agent connection layer (`ACPConnection`, `UnifiedSession`, `LineDiff`) | Done. Swift tests with a stand-in agent (`app/Tests/fixtures/fake-acp-agent.mjs`) pass in CI |
| Agent catalog as data (`app/config/agents.json`), agent checks (`AgentProbe`: version, sign-in, billing, models) | Done, in CI. Not yet run against the real agents on the development Mac |
| Unified conversations in the host (`UnifiedHost`) and the bridge messages | Done, in CI |
| The Switch (`web/js/switch.js`, `switchmodel.js`) and the conversation view (`web/js/unified.js`, `markdown.js`) | Written and wired in. Unit tests and the browser harness pass (69 checks); the self-test drives both with the stand-in agent. See the CI run of the latest commit for the macOS result |
| Continuity (project context, reading git, handoff with consent, the switching transaction; CONTINUITY.md) | Built and passing in CI, then reviewed for security on its own and repaired (D-033, D-034, D-035 amended; D-037). See the CI run of the latest commit for the macOS result of the repairs. Not yet run with real agents on the development Mac |
| Vision (pictures: paste, drop, choose, previews, looking, removing; image blocks in a conversation, a private file and its path in a terminal; D-038 to D-040) | Built. Interface: unit tests and the browser harness pass (155 checks, with the picture helper's own function run in Chromium). Host: `Pictures`, `PictureFolder`, `ImageWorker`, `ImageHost`, XCTest cases and a `vision` step in the self-test; see the CI run of the latest commit for the macOS result. Its own security review is still to do. Not yet tried with a real screenshot, Finder or real agents on the development Mac |
| Stage improvements | Not started |
| Acceptance run on the development Mac with Grok Build (Unified) and Claude Code (Native) | Not started |

## How to resume

1. Read AGENTS.md, then this file, then PROGRESS.md.
   Known gaps to close before v0.2 is called done: nothing of v0.2 has run on the development
   Mac; how the real agents treat `@path` in a first message, and a pasted image path, is
   unchecked (SECURITY.md, PROVIDERS.md); ARCHITECTURE.md and TESTING.md do not describe v0.2
   yet.
2. `cd app && scripts/build.sh && npm test && swift test && scripts/selftest.sh` on a Mac; or push
   and read the CI run. Without a Mac, `npm test` and `npm run check` cover the interface only.
3. Three places can verify things, and they are not equal: the development Mac (real screen, GPU,
   signed-in agents: the only place measurements and agent checks count), CI (correctness on
   macOS), Chromium with a stand-in host (interface logic only).

## Waiting on the owner

Listed in RELEASE-READINESS.md under "Needs the owner". None of it blocks v0.2.
