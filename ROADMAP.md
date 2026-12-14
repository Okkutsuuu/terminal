# Roadmap

Last updated 13 December 2026. Progress against this lives in [PROGRESS.md](PROGRESS.md), and
the state right now in [CURRENT_STATE.md](CURRENT_STATE.md).

Order of work: v0.1 → v0.1.1 → v0.2 → v0.2.1 → v0.3. Nothing merges into `main` and nothing is
released publicly without the owner.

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

### Phase 5: Release candidate (carried into v0.1.1)

- Done: Settings sections complete, shortcut rebinding, reduced motion, increased contrast and
  reduced transparency followed from the system, spoken notices through a live region.
- Still needs a person or a device: VoiceOver pass; the target M3 / 16 GB; manual Stage checks
  with the owner's accounts (TESTING.md, P-4); floating Stage over a full-screen app.
- Signing: ad hoc. Developer ID signing and notarization need an Apple Developer account; until
  then, first launch needs the Gatekeeper steps in TESTING.md.

## v0.1.1 Stabilization (built and verified on macOS 26 in CI, 13 Dec 2026)

An audit of v0.1 ([AUDIT-V0.1.md](AUDIT-V0.1.md)) and its fixes, with no new features: sessions
survive a crash of the interface's process (D-022), output is flow-controlled (D-023), each
terminal descriptor is closed exactly once, a paste cannot end itself, the Launchpad's idle load
is gone (D-024), the Stage refuses capture, CI builds and tests every push on macOS (D-025).
What was verified where is in [RELEASE-READINESS.md](RELEASE-READINESS.md).

## v0.2 Unification

One place to choose who does the work, a memory that belongs to the project and not to an agent,
and pictures in prompts. Detail in [PROVIDERS.md](PROVIDERS.md) and
[CONTINUITY.md](CONTINUITY.md).

- **Okkutsu Switch.** A selector for agent, model and reasoning effort. Every agent declares what
  it can really do (found by asking the installed program, not assumed), and anything it cannot
  do is shown as unavailable. Two ways to run an agent:
  - *Native Mode*: the agent's own interface in a terminal, exactly as v0.1 does, started with
    the chosen model and effort where the agent has flags for them.
  - *Unified Mode*: Okkutsu's own conversation view over the agent's published protocol (the
    Agent Client Protocol), for agents whose makers allow that with the person's own sign-in.
- **Okkutsu Continuity.** A local, per-project record of the goal, decisions, plan and state of
  the work, kept by Okkutsu, so a task can move from one agent to another. Switching is explicit,
  shows what will be handed over, and never sends one provider's data to another silently.
- **Okkutsu Vision.** Paste or drop an image into a prompt. Images go to an agent through its
  documented attachment path only; raw image bytes are never written into a terminal.
- **Stage.** Better behaved media and clearer controls, within each platform's rules.
- **Gate.** Two agent integrations verified end to end on a real Mac in a throwaway git
  repository, all v0.1.1 checks still passing, no measurable slowdown.

## v0.2.1 Orbital Motion

The motion system: DESIGN.md 12, decided in D-046. Written, reviewed independently and
repaired; its checks pass in a browser with a stand-in host. Its build, its measurements on a
Mac and its disk image are what is left (RELEASE-READINESS.md).

An orbit that answers the pointer and the agent being chosen, the Launchpad leaving above a
workspace that is already in use, layout that eases (the Stage shown, hidden, docked, floated;
splits), panels and menus that arrive and leave, tabs, the working arc and state glyphs, the
steps of a handoff, a change of appearance. One system with four rules: nothing waits for it,
terminal text does not move, it follows state, and it costs next to nothing when nothing is
happening. Reduced motion is honoured everywhere, frame pacing and load are measured on every
self-test run, and nothing may cost keystroke latency or idle load (the lesson of
AUDIT-V0.1.md A-04).

- **Gate.** The approved look unchanged, the motion clearly better, reduced motion honoured,
  nothing slower to answer, no measurable cost to the terminal, everything that worked still
  working, and a disk image built.

## v0.3 Orchestration

Several agents on one project without stepping on each other. Detail in
[ORCHESTRATION.md](ORCHESTRATION.md).

- A workspace that shows every agent, what it is doing and what it is waiting for.
- Structured tasks with an owner, a state and a result.
- One git worktree per agent, so parallel work is isolated; merging back is explicit and a
  conflict is never resolved automatically.
- Review and repair loops that stop after a set number of rounds.
- Usage safeguards: limits on parallel agents, rounds and running time, visible before they bite.
- No agent's permission prompt is ever answered by Okkutsu.

DESIGN.md section 17 names where these fit: a provider choice in the New session menu, continuity
on the Launchpad's resume card, attachments as a palette command.
