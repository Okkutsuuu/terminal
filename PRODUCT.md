# Okkutsu Terminal: product

Status: v0.1 Foundation built and stabilized (v0.1.1). v0.2 Unification, v0.2.1 Orbital Motion
and v0.3 Orchestration are built on top of it and have met their gates on a Mac: the tree is
`0.3.0`, not merged or released until the owner says so ([ROADMAP.md](ROADMAP.md),
[RELEASE-READINESS.md](RELEASE-READINESS.md)). Last updated 14 December 2026.

Okkutsu Terminal is a standalone macOS terminal for people who work with coding agents. The
terminal is the product: real pseudo-terminals, a native shell, and the agents people already use
(Claude Code, Codex, Grok Build, OpenCode) running unmodified. Around it, Okkutsu adds a Stage for media while
an agent works, and Smart Focus, which tells the person when an agent is waiting for them.

The approved design is [DESIGN.md](DESIGN.md): **Zero Gravity** for what the interface does, and
since 19 December 2026 its section 21 for how it looks, by the owner's direction (D-053). It is
not to be redesigned. Changes to it happen only when the owner asks or a verified technical
limit requires one, and are recorded in [DECISIONS.md](DECISIONS.md).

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
| Appearance | Light and dark interface, independent terminal themes (Paper, Ink, Midnight, Graphite since 0.3.0) |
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

**The look (19 December 2026).** The owner asked for the interface to be redrawn with the feel
of ontivum.com, and for 0.3 to be polished to the point of release before anything is built on
it. Okkutsu is a terminal for people who work in a command line, set beside Warp and Ghostty
rather than beside chat applications. DESIGN.md section 21 and DECISIONS.md D-053 hold the
result; where the lines below name Zero Gravity's look, section 21 has replaced it.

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

## v0.2 Unification: what it adds

Built on the working branch, and done: its acceptance run with the real Grok Build and Claude
Code passed on the development Mac, 62 of 62 ([RELEASE-READINESS.md](RELEASE-READINESS.md)).

| Area | Requirement |
|---|---|
| The Switch | One selector for agent, model and reasoning effort. What an agent offers is asked of the installed program, never assumed; what it cannot do is shown as unavailable. Model names are never fixed in the app |
| Native Mode | The agent's own interface in a terminal, as in v0.1, started with the chosen model and effort where the agent has flags for them. Claude Code and Codex run this way, because their providers' terms ask for it on a subscription ([PROVIDERS.md](PROVIDERS.md)) |
| Unified Mode | Okkutsu's own conversation view over the Agent Client Protocol, with the person's own sign-in, for agents whose makers allow it. Today that is Grok Build |
| Sign-in and billing | Each agent's own sign-in, shown as found. Okkutsu holds no agent credential. A key in the environment that would move work to paid API billing is named before a session starts, never used silently |
| Continuity | A local record per project (goal, decisions, plan, state), kept by Okkutsu, that the person can read, edit, clear, export and turn off. Moving a task to another agent is explicit, shows exactly what will be sent, leaves secrets out by default, and leaves the first agent's session to be resumed. A handoff carries verified facts, not the whole conversation, and says so ([CONTINUITY.md](CONTINUITY.md)) |
| Vision | Paste, drop or choose a picture for a prompt. It is opened in a sealed helper, stays on the Mac until the person sends it, and reaches an agent only through that agent's documented path: an image block in a Unified conversation, a private file and its path in a terminal. Picture bytes are never written into a terminal, and nothing is called attached before the agent took it |
| Stage | Nine sites listed (YouTube, Shorts, Instagram, Reels, TikTok, Twitch, X, Reddit, Spotify), each the site itself. Controls and Smart Focus quieting only where a recorded run on a Mac proved them; a notice only elsewhere. Profiles for more than one account, each with storage of its own. The Stage opens no windows; a page opened in the browser is said to be outside Okkutsu |

Unchanged from v0.1: no account, no backend, no telemetry; agents unmodified; Zero Gravity.

## v0.3 Orchestration: what it adds

Built on the working branch, and done: a round on the development Mac, and a run there with
the real Claude Code and Grok Build, 26 of 26 ([RELEASE-READINESS.md](RELEASE-READINESS.md)).
How it works: [ORCHESTRATION.md](ORCHESTRATION.md).

| Area | Requirement |
|---|---|
| A run | A list of tasks the person writes for one project: objective, requirements, how to tell it is done, what it starts after, an agent with its model and level, what it may touch, whether tests are run. Okkutsu picks no agent and writes no task |
| The Agents panel | One control in the bar; for each task its agent, model, provider and billing, where it works, its state and attempt, what waits for the person, what git says it changed, how the tests ended, and usage where the agent reports it. Detail opens where it is asked for; it fits a 13-inch display |
| Isolation | A task that changes files works in a git worktree of its own, on a branch of its own, outside the project's folder. The person's folder, branch, uncommitted changes and untracked files are not touched |
| Handoffs between tasks | A brief Okkutsu builds and the person reads before it is sent: the task, where it works, what git and the tests say came before, and earlier agents' reports marked as unchecked. Short reports, not transcripts |
| Review and tests | A task is done on what Okkutsu read itself (git, the test command's exit status) or on the person's word, said as theirs. A review judges the changes, not the report. Both loops stop at the attempts the person set |
| Bringing work in | Shown first, file by file and line by line, with whether it fits the branch now. Staged in the person's folder, never committed. A conflict is named, never resolved |
| Cleaning up | A working copy goes only once its work is on its branch, after asking about files on no branch; a branch whose work is nowhere else is named before it goes |
| Safeguards | Which agents a run may start (none until the person says), how many at once, how often a task is tried, a pause at a reported cost. Counted by the app itself. No agent is put in another's place and nothing changes how an agent bills |
| Without git | One agent at a time in the folder itself, and the panel says what it cannot do there |

Unchanged: agents unmodified, their questions the person's to answer, no account, no backend,
no telemetry, Zero Gravity.

## Not in v0.2

Belong to later versions ([ROADMAP.md](ROADMAP.md)). The architecture leaves room for them:

- Changing the model of a running session where the agent needs a new session for it.
- Unified Mode for Claude Code or Codex on a subscription: their providers do not allow it for
  a product like this one (PROVIDERS.md). It is offered only where the terms allow it.
- Several agents on one project: v0.3 Orchestration. Built since; ORCHESTRATION.md.
  Switching agents automatically is not in it and is not planned: a change of agent is
  always the person's (D-051).
- **Orbital Motion**, the full motion system (organic orbital particles, cursor response, fluid
  transitions): v0.2.1. Built since; DESIGN.md 12.
