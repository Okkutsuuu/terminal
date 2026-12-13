# Roadmap

Last updated 13 December 2026. Progress against this lives in [PROGRESS.md](PROGRESS.md).

Each phase ends with a verified milestone: a build that runs on a Mac, checks recorded in
[TESTING.md](TESTING.md), and one commit (or one pull request) per milestone.

## v0.1 Foundation

### Phase 0: Technical feasibility (current)

Prove the risky parts on a real Mac before production code exists. Output: [FEASIBILITY.md](FEASIBILITY.md)
and the stack decision in [DECISIONS.md](DECISIONS.md).

- Host and terminal engine: native app, real PTY, login shell, emulator compatibility with Claude Code and Codex
- Media: Stage playback, media control, floating, what each platform allows
- Sign-in: what is refused inside an embedded view, and the browser fallback
- Agent events: hooks and terminal signals for Claude Code, Codex, OpenCode
- Smart Focus: event to pause, end to end
- Security boundary: remote content cannot reach the privileged side

### Phase 1: Skeleton

- `app/` package: host, interface bundle, build script producing `Okkutsu.app` and a `.dmg`
- One terminal session with the Zero Gravity sheet, Paper and Graphite themes, bundled fonts
- Settings store (local JSON), appearance follows the system or a choice
- Branding read from one configuration file

### Phase 2: Sessions and workspaces

- Tabs, new-session menu (shell or detected agent), close confirmation, `⌘1`–`⌘9`
- Splits with focused and resting sheets
- Launchpad: resume card, recent projects, interactive agent orbit, startup preference
- Workspace restore
- Command palette

### Phase 3: Stage

- Docked Stage with drag to resize, 80-column rule with user exceptions
- Landscape and vertical shapes, better use of height in landscape
- Floating panel: draggable, resizable, corner snapping, stays above full-screen spaces
- Now-playing chip while hidden; pause-when-hidden preference
- Platform list with what has been tested on each; browser fallback for sign-in

### Phase 4: Smart Focus and agents

- Agent detection on the login `PATH`
- Consent sheet for agent hooks, showing exact file and lines; removal
- Presence glyphs from hooks, then terminal signals
- Notice on the tab, media pause / mute / notify / off, optional resume, system notification

### Phase 5: Release candidate

- Settings sections complete, shortcut rebinding
- Accessibility pass (VoiceOver, contrast, reduced motion, increased contrast)
- Performance pass on the target M3 / 16 GB
- Signed and, if a Developer ID is available, notarized `.dmg`; otherwise documented Gatekeeper steps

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
