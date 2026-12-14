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

- **v0.2 Unification** is next (ROADMAP.md): agent adapters with declared capabilities and the
  Switch selector; Unified Mode over the Agent Client Protocol (Grok Build first); Continuity;
  Vision. PROVIDERS.md holds the research every adapter is built from, including what each
  vendor's terms allow. Read it before touching anything about agents.

## How to resume

1. Read AGENTS.md, then this file, then PROGRESS.md.
2. `cd app && scripts/build.sh && npm test && swift test && scripts/selftest.sh` on a Mac; or push
   and read the CI run. Without a Mac, `npm test` and `npm run check` cover the interface only.
3. Three places can verify things, and they are not equal: the development Mac (real screen, GPU,
   signed-in agents: the only place measurements and agent checks count), CI (correctness on
   macOS), Chromium with a stand-in host (interface logic only).

## Waiting on the owner

Listed in RELEASE-READINESS.md under "Needs the owner". None of it blocks v0.2.
