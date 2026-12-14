# Okkutsu Terminal: product

Status: v0.1 Foundation built and stabilized (v0.1.1); v0.2 Unification in progress
([ROADMAP.md](ROADMAP.md)). Last updated 14 December 2026.

Okkutsu Terminal is a standalone macOS terminal for people who work with coding agents. The
terminal is the product: real pseudo-terminals, a native shell, and the agents people already use
(Claude Code, Codex, Grok Build, OpenCode) running unmodified. Around it, Okkutsu adds a Stage for media while
an agent works, and Smart Focus, which tells the person when an agent is waiting for them.

The approved visual direction is **Zero Gravity** ([DESIGN.md](DESIGN.md)). It is not to be
redesigned. Changes to it happen only when a verified technical limit requires one, and are
recorded in [DECISIONS.md](DECISIONS.md).

## Who it is for

One person on one Mac, running several agent sessions across a few projects, who wants something
to watch or listen to while agents work and does not want to miss the moment an agent needs them.

Target machine: MacBook Pro M3, 16 GB, Apple Silicon only. Local first. No account, no backend,
no telemetry.

## v0.1 Foundation: what ships

| Area | Requirement |
|---|---|
| App | Standalone, independently installable macOS app for Apple Silicon, standard `.app` in a `.dmg` |
| Terminal | Genuine terminal engine on real PTYs, native login shell, established open-source emulator |
| Agents | Claude Code, Codex and OpenCode work unmodified in a session |
| Sessions | Multiple sessions as tabs, splits, `⌘1`–`⌘9`, close confirmation for running processes |
| Workspaces | Projects (folders) and workspaces, recent projects, restore on launch |
| Settings | Persistent settings, stored locally |
| Stage | Dockable, resizable media surface; floating mode where feasible |
| Media | Real YouTube playback through supported mechanisms; Instagram and other platforms where technically supported |
| Sign-in | Browser-connected fallback where a site refuses sign-in inside an embedded view |
| Smart Focus | Knows when an agent waits for the person; marks the session; optionally quiets media |
| Palette | Command palette (`⇧⌘P`) reaching every action |
| Appearance | Light and dark interface, independent terminal themes (Paper, Graphite) |
| Packaging | Standard macOS application packaging |

## Behaviour decided by the product owner

These answer the open questions in DESIGN.md section 18.

**Stage hidden while playing.** Playback keeps running by default, with a compact media indicator
and accessible playback controls where the platform permits. A setting pauses playback
automatically when the Stage is hidden.

**Agent needs attention.** Media pauses by default where supported. Smart Focus settings offer
Pause, Mute, Notification only, and Disabled. An optional setting resumes media automatically when
the agent continues working. Okkutsu never resumes something the person paused by hand.

**Launch.** Show the Launchpad when there is no workspace to restore; otherwise restore the previous
workspace where technically possible. Startup preference: Restore previous workspace, Always show
Launchpad, or Open a fresh terminal.

**Logo (13 December 2026).** The sleeping cat in `design/brand/Okkutsu-Final` is the final logo:
the app icon and the mark inside the app (DECISIONS.md D-021).

## Design refinements approved with Zero Gravity

Targeted improvements, not a redesign:

- Landscape Stage uses the available height better (less empty space above and below the video).
- The Launchpad's orbital agent pills are interactive: choosing one starts that agent.
- Navigation, session tabs and Stage controls stay discoverable.
- The floating player is draggable, resizable, and snaps to corners where supported.
- Floating media does not needlessly cover terminal content.
- Terminal typography and spacing are verified on a real Mac.
- Accessibility holds in both appearances.
- The 80-column docking rule stays, with user-configurable layouts and exceptions.

## Non-negotiables

- Remote content never reaches shell execution, source code, environment variables, AI
  credentials or privileged native interfaces. See [SECURITY.md](SECURITY.md).
- No bypassing OAuth restrictions, platform security, streaming restrictions or agent permissions.
- No faked functionality. Every visible control works, is clearly marked unavailable, or is absent.
- Okkutsu never answers an agent's permission prompt and never sends keystrokes on the person's
  behalf.

## Not in v0.1

Belong to v0.2 and later ([ROADMAP.md](ROADMAP.md)). The architecture must leave room for them:

- Universal AI provider selector, unified subscription authentication
- Cross-provider model switching, reasoning-level selector
- Cross-agent continuity engine, universal project memory
- Native screenshot pasting, image attachments, unified AI prompt composer
- Automatic agent switching, multi-agent orchestration
- **Orbital Motion**, the full motion system (organic orbital particles, cursor response, fluid
  transitions). v0.1 keeps the current, simpler motion and an architecture that can host it.
