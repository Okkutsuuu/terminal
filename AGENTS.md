# AGENTS.md

Instructions for any coding agent (Codex, Claude Code, others) working in this repository.
Read this, then [PROGRESS.md](PROGRESS.md), before changing anything.

## What this is

Okkutsu Terminal: a native macOS terminal for working with coding agents, with a media Stage and
Smart Focus. Version in the tree: `0.3.0` (D-052). v0.1.1 (v0.1 Foundation, audited and
stabilized) is done. v0.2 Unification, v0.2.1 Orbital Motion and v0.3 Orchestration are built
on top of it, reviewed, passing on macOS with a stand-in agent, and each has met its gate on
a Mac: v0.2's acceptance run with real agents passed 62 of 62, v0.2.1's working arc was
measured again, and v0.3 was run once with real agents (26 of 26). Nothing is merged or
released until the owner says so. The app is in `app/`. Work follows ROADMAP.md. Read
[CURRENT_STATE.md](CURRENT_STATE.md) for where things stand right now.

## Documents

| File | Holds | Update when |
|---|---|---|
| [PRODUCT.md](PRODUCT.md) | What v0.1 is, owner decisions, what is out of scope | Scope or an owner decision changes |
| [DESIGN.md](DESIGN.md) | The approved design: what the interface does (Zero Gravity), and how it looks since 19 December 2026 (section 21) | Only when the owner asks, or a verified technical limit forces a change (log it in DECISIONS.md) |
| [ARCHITECTURE.md](ARCHITECTURE.md) | How the app is built: processes, modules, data flow | Structure changes |
| [SECURITY.md](SECURITY.md) | Trust zones and rules | Any change near the web views, the bridge, PTYs or hooks |
| [FEASIBILITY.md](FEASIBILITY.md) | What was proven on a Mac, what was not | A spike or test changes a finding |
| [DECISIONS.md](DECISIONS.md) | Numbered decision records | Every non-obvious choice |
| [TESTING.md](TESTING.md) | How to verify, and what has been verified where | New checks, new results |
| [ROADMAP.md](ROADMAP.md) | Phases and later versions | Plan changes |
| [PROGRESS.md](PROGRESS.md) | Where work stands, what is next | End of every working session |
| [CURRENT_STATE.md](CURRENT_STATE.md) | One page: branch, what works, what is in flight, how to resume | Before stopping or handing over |
| [AUDIT-V0.1.md](AUDIT-V0.1.md) | The v0.1 audit: findings, severity, what was fixed | Only to correct it |
| [RELEASE-READINESS.md](RELEASE-READINESS.md) | Per version: what was verified where, known limits, what needs the owner | Every version |
| [CHANGELOG.md](CHANGELOG.md) | What changed in each version, for people | Every version |
| [TOOLING.md](TOOLING.md) | Tools and versions the build, tests and CI use | A tool or version changes |
| [PROVIDERS.md](PROVIDERS.md) | Each agent: modes its provider allows, sign-in, billing, flags, what was checked and when | An agent, a flag or a provider's terms change |
| [CONTINUITY.md](CONTINUITY.md) | Project context, reading git, the handoff and the switch, step by step | Anything near project context, git reading or handoffs changes |
| [ORCHESTRATION.md](ORCHESTRATION.md) | Several agents on one project: runs, tasks, working copies, briefs, evidence, limits | Anything near runs, tasks, working copies or integrating changes |

## Repository layout

```
DESIGN.md, *.md        project documents (root)
design/                the Zero Gravity prototypes and previews of v0.1 (history; do not edit casually)
design/brand/          the owner's logo package and app icon (D-021)
spikes/host/           Phase 0 spike: Swift host + WKWebView + xterm.js + PTY + Stage self-test
spikes/agent-events/   Phase 0 spike: agent hook and notification research
app/                   the app; its layout is in ARCHITECTURE.md
```

## Build and verify the app

Needs macOS 14+, Apple Silicon, Command Line Tools (Swift 6) and Node (the build installs the
xterm.js and font packages from the lock file; the interface tests use it too).

```bash
cd app && scripts/build.sh
```

`--debug` enables the web inspector; `--dmg` also writes `build/Okkutsu-<version>.dmg`. Tests:

```bash
cd app && npm test
```

```bash
cd app && DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer swift test
```

The self-test drives the real app (about a minute each; `--test-sites` adds a YouTube check,
muted). The second line ends the interface's process on purpose and checks that sessions survive:

```bash
cd app && scripts/selftest.sh
cd app && scripts/selftest.sh crash --test-crash
```

It prints what passed. Results land in `app/results/<name>/results.json` with snapshots beside it
(git-ignored). `scripts/acceptance.sh` is different: it works with the real agents signed in on
the Mac and uses a little of the owner's plans with them (TESTING.md A-7; `scripts/acceptance.sh
run` is the same for a run of two tasks, A-9). Run either only when the owner's Mac is meant to. TESTING.md says what each part means. CI runs all of this on macOS for every push
(TESTING.md, A-6); without a Mac, `npm run check` drives the interface in Chromium with a stand-in
host (A-5), which is useful but is not macOS verification.

## Rules

- **The design is approved.** Do not redesign. Implement DESIGN.md: section 21 for the look
  (the owner's direction of 19 December 2026, D-053), the rest for what the interface does.
  Deviations need the owner's word or a verified technical reason, recorded in DECISIONS.md.
- **No fake functionality.** A visible control works, is clearly marked unavailable, or is absent.
- **Security boundary.** Remote content never loads in the interface web view and never reaches
  the PTY bridge. Read SECURITY.md before touching web views, the bridge, PTYs or hooks.
- **Version boundaries.** Build what the version in flight calls for (ROADMAP.md) and nothing
  from a later one. Keep room for the later ones.
- **Agents are unmodified.** Never answer an agent's prompt or send keystrokes on the person's behalf.
  Never edit a user's agent config without the consent flow.
- **Git changes go through one place.** Reading a repository goes through `Git.read`, changing
  one through `GitWork` (D-033, D-048). No `git merge`, `reset`, `stash`, `push` or forced
  anything on a person's repository, and no program a repository names is ever run.
- **A run stays the person's.** Okkutsu picks no agent, writes no task, starts no agent the
  person did not allow, and never calls work correct because an agent said so
  (ORCHESTRATION.md).
- **Verified vs unverified.** Say which. Cloud or headless Chromium results do not count as macOS
  verification.
- **Performance first.** Target is an M3 with 16 GB. Nothing may delay keystrokes or output.
- **Motion has four rules** (DESIGN.md 12): nothing waits for it, terminal text does not move,
  it follows state, and it costs next to nothing when nothing is happening. Off under reduced
  motion. No animation library.
- **Simplicity.** Smallest code that does the job. No speculative abstractions.
- **No secrets or personal data** in commits: no tokens, no absolute paths under a home directory,
  no machine identifiers, no email addresses.

## Git

- `main` is the stable branch. Work on short-lived branches (`phase0/…`, `feat/…`, `fix/…`) and
  merge by pull request.
- `claude/peaceful-curie-actsyn` holds the original design work. Keep it; never force-push or
  delete history.
- Commit verified milestones individually, with a message that says what was verified.
- Commits use the repository's configured identity. Do not commit as a personal email address.
