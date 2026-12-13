# AGENTS.md

Instructions for any coding agent (Codex, Claude Code, others) working in this repository.
Read this, then [PROGRESS.md](PROGRESS.md), before changing anything.

## What this is

Okkutsu Terminal: a native macOS terminal for working with coding agents, with a media Stage and
Smart Focus. Current version: v0.1 Foundation. The app is built in `app/` (Phases 1–4); release
candidate work (Phase 5) is in progress. See PROGRESS.md.

## Documents

| File | Holds | Update when |
|---|---|---|
| [PRODUCT.md](PRODUCT.md) | What v0.1 is, owner decisions, what is out of scope | Scope or an owner decision changes |
| [DESIGN.md](DESIGN.md) | The approved Zero Gravity visual specification | Only when a verified technical limit forces a change (log it in DECISIONS.md) |
| [ARCHITECTURE.md](ARCHITECTURE.md) | How the app is built: processes, modules, data flow | Structure changes |
| [SECURITY.md](SECURITY.md) | Trust zones and rules | Any change near the web views, the bridge, PTYs or hooks |
| [FEASIBILITY.md](FEASIBILITY.md) | What was proven on a Mac, what was not | A spike or test changes a finding |
| [DECISIONS.md](DECISIONS.md) | Numbered decision records | Every non-obvious choice |
| [TESTING.md](TESTING.md) | How to verify, and what has been verified where | New checks, new results |
| [ROADMAP.md](ROADMAP.md) | Phases and later versions | Plan changes |
| [PROGRESS.md](PROGRESS.md) | Where work stands, what is next | End of every working session |

## Repository layout

```
DESIGN.md, *.md        project documents (root)
design/                approved Zero Gravity prototypes and previews (do not edit casually)
design/brand/          the owner's logo package and app icon (D-021)
spikes/host/           Phase 0 spike: Swift host + WKWebView + xterm.js + PTY + Stage self-test
spikes/agent-events/   Phase 0 spike: agent hook and notification research
app/                   the v0.1 app; its layout is in ARCHITECTURE.md
```

## Build and verify the app

Needs macOS 14+, Apple Silicon, Command Line Tools (Swift 6), Node (the build installs the xterm.js
and font packages with npm on first run; the interface tests use it too), and `ffmpeg` for the
self-test clip.

```bash
cd app && scripts/build.sh
```

`--debug` enables the web inspector; `--dmg` also writes `build/Okkutsu-<version>.dmg`. Tests:

```bash
cd app && node --test web/test/
```

```bash
cd app && DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer swift test
```

The self-test drives the real app (about a minute; `--test-sites` adds a YouTube check, muted):

```bash
cd app && rm -rf results/run && mkdir -p results/run && open -W -n build/Okkutsu.app --args --selftest --results "$PWD/results/run" --test-media "$PWD/build/test.mp4" --size 1440x900
```

Results land in `app/results/run/results.json` with snapshots beside it (git-ignored). TESTING.md
says what each part means. The Phase 0 spike's own commands are in TESTING.md, P-1 and P-2.

## Rules

- **Zero Gravity is approved.** Do not redesign. Implement DESIGN.md; deviations need a verified
  technical reason recorded in DECISIONS.md.
- **No fake functionality.** A visible control works, is clearly marked unavailable, or is absent.
- **Security boundary.** Remote content never loads in the interface web view and never reaches
  the PTY bridge. Read SECURITY.md before touching web views, the bridge, PTYs or hooks.
- **Version boundaries.** Do not build v0.2 features (PRODUCT.md, "Not in v0.1"). Keep room for them.
- **Agents are unmodified.** Never answer an agent's prompt or send keystrokes on the person's behalf.
  Never edit a user's agent config without the consent flow.
- **Verified vs unverified.** Say which. Cloud or headless Chromium results do not count as macOS
  verification.
- **Performance first.** Target is an M3 with 16 GB. Nothing may delay keystrokes or output.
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
