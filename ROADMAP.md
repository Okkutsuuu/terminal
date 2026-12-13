# Roadmap

Last updated 13 December 2026. Progress against this lives in [PROGRESS.md](PROGRESS.md).

Each phase ends with a verified milestone: a build that runs on a Mac, checks recorded in
[TESTING.md](TESTING.md), and one commit (or one pull request) per milestone.

## v0.1 Foundation

### Phase 0: Technical feasibility (done)

Proved the risky parts on a real Mac before production code existed. Output: [FEASIBILITY.md](FEASIBILITY.md)
and the stack decision in [DECISIONS.md](DECISIONS.md) (D-003 to D-012).

### Phases 1–4: the v0.1 app (built, 13 Dec 2026)

Built together in `app/` on `feat/v0.1-app`. Checked by the automated self-test on the
development Mac (TESTING.md, A-2); not yet on the target M3.

- Phase 1, skeleton: `app/` package, `scripts/build.sh` producing `Okkutsu.app` and, with
  `--dmg`, a `.dmg`; Zero Gravity sheet; Paper and Graphite themes; bundled Geist and JetBrains
  Mono; settings store; appearance follows the system or a choice; branding from one file.
- Phase 2, sessions and workspaces: tabs, new-session menu (shell or detected agent), close
  confirmation, `⌘1`–`⌘9`, splits with focused and resting sheets, Launchpad (resume card,
  recent projects, interactive agent pills, startup preference), workspace restore (D-014),
  command palette.
- Phase 3, Stage: docked with drag to resize, 80-column rule with a setting (0 turns it off),
  landscape and vertical shapes, media using the column's height (D-015), floating panel with
  drag, resize and corner snapping, now-playing chip, pause-when-hidden, per-platform tested
  controls (D-018), open in browser.
- Phase 4, Smart Focus and agents: detection on the login `PATH`, presence from terminal signals,
  notice on the tab, pause / mute / notify / off, optional resume, system notification.
  Agent hooks and their consent sheet are not in v0.1 (D-017).

### Phase 5: Release candidate (in progress)

- Done: Settings sections complete, shortcut rebinding, reduced motion, increased contrast and
  reduced transparency followed from the system, spoken notices through a live region.
- To do: VoiceOver pass by a person; performance pass on the target M3 / 16 GB; manual Stage
  checks with the owner's accounts (TESTING.md, P-4); floating Stage over a full-screen app.
- Signing: ad hoc. Developer ID signing and notarization need an Apple Developer account; until
  then, first launch needs the Gatekeeper steps in TESTING.md.

## Orbital Motion (track, not a phase)

The future motion system. Not built in v0.1; the interface is structured so it can be added
without rework (motion tokens in one place, Launchpad orbit isolated in one component, transitions
driven by state changes rather than ad-hoc timers).

Organic orbital particles, cursor-responsive particles, interactive agent selection, fluid
Launchpad-to-workspace transitions, Stage expansion and contraction, docking and floating
transitions, session switching, contextual menu animation, refined activity indicators, appearance
transitions, purposeful microinteractions.

## v0.2 and later

Universal AI provider selector, unified subscription authentication, cross-provider model switching,
reasoning-level selector, cross-agent continuity engine, universal project memory, native screenshot
pasting, image attachments, unified AI prompt composer, automatic agent switching, multi-agent
orchestration.

DESIGN.md section 17 names where these fit without reserving space now: a provider choice in the
New session menu, continuity on the Launchpad's resume card, attachments as a palette command.
