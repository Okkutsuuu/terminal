# Progress

Read this first when picking up the work (after CURRENT_STATE.md, which is shorter). Last updated
14 December 2026.

## Where things stand

**v0.1.1 is done** on `claude/project-thread-zzyu4e` (stacked on `feat/v0.1-app`): v0.1 was
audited ([AUDIT-V0.1.md](AUDIT-V0.1.md)), its defects fixed, and the result verified on the
development Mac and on macOS 26 in CI ([RELEASE-READINESS.md](RELEASE-READINESS.md)).
**v0.2 Unification is in progress** ([ROADMAP.md](ROADMAP.md)).

| Area | State |
|---|---|
| Repository | `main` from the design commit; Phase 0 in PR #1; v0.1 in PR #2; v0.1.1 stacked on it. CI on every push |
| Terminal | Verified: login shell, typing, output, resize, find, splits, close confirmation; echo p95 2 to 4 ms, 18.5 to 19.6 MB/s. Since v0.1.1: flow control, sessions survive a crash of the interface, last output kept, a paste cannot end itself |
| Workspaces | Verified: Launchpad, opening a workspace, tabs, palette, closing the last workspace, restore across two launches (D-014). Built, not checked automatically: `⌘1`–`⌘9` |
| Presence and Smart Focus | Verified with OSC 7501 from the test's own shell: notice, announcement, media quieted and released. Real agents verified in Phase 0 |
| Stage | Verified: docked, floating, 80-column rule, chip, overlays covering it, isolation from the page's world, microphone refused. YouTube pause, mute, suspension verified signed out. Not verified: signed-in YouTube, Instagram, floating over full-screen apps |
| Settings | Verified: all eight sections open and the dark appearance applies. Built, not checked automatically: shortcut rebinding, privacy actions |
| Agents | Claude Code, Codex, Grok Build and OpenCode are recognised when installed. Grok Build was added in v0.1.1 |
| v0.2 so far | The Switch, Native and Unified Mode (Grok Build over the Agent Client Protocol; Claude Code and Codex stay in Native Mode by their providers' terms, PROVIDERS.md), and Continuity with the safe switch (CONTINUITY.md). Verified in CI on macOS with a stand-in agent. Not yet verified with real agents on the development Mac |
| Brand | The owner's sleeping-cat logo is the app icon and the in-app mark (D-021) |
| Packaging | `scripts/build.sh` builds the app and, with `--dmg`, a disk image, from the lock file. Ad-hoc signed; not notarized |

## Next

1. v0.2 Unification, what is left, in this order: Vision; Stage improvements; the documents for
   v0.2 (ARCHITECTURE.md, TESTING.md, CHANGELOG.md, RELEASE-READINESS.md); the acceptance run on
   a real Mac with Grok Build and Claude Code.
2. Then v0.2.1 Orbital Motion and v0.3 Orchestration.
3. Owner, whenever convenient: the list in RELEASE-READINESS.md, "Needs the owner".

## Notes for whoever continues

- Run the self-test after any change near layout, the Stage or Smart Focus; it catches what unit
  tests cannot (TESTING.md, A-2). Keep its window visible: covered windows stop drawing (D-020).
- A self-test check that reads the screen must read the screen (`tail(s, rows)`), not the last few
  buffer lines: after `clear` those are blank. Two checks were wrong that way in v0.1.1.
- The Swift compiler is only on a Mac or in CI. CI puts compiler errors, test failures and the
  self-test's numbers on the run as annotations.
- `--test-sites` needs a normal network; a slow one leaves YouTube's player unstarted.
- Agent TUIs write their own config. Okkutsu never edits agent configuration in v0.1 (D-017).
- Results under `app/results/` and `spikes/host/results/` contain personal paths; they are
  git-ignored.
- The secret filter's rules are run by Apple's pattern engine, which is not the one a browser
  or Node has. A rule it cannot read finds nothing, silently: `ContinuityTests` checks that
  every rule compiles and that the longest sendable text is filtered whole. Change a rule only
  with that test in CI.
- Anything that reads a repository goes through `Git.read`. Do not add a git call beside it:
  the safeguards (D-033) live there.
