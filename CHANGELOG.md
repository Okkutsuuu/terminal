# Changelog

What changed in each version, in plain words. Engineering detail is in DECISIONS.md and, for
v0.1.1, AUDIT-V0.1.md.

## 0.1.1 — 13 December 2026 (stabilization, not yet released)

Nothing new to look at. v0.1 was audited and made dependable before v0.2 builds on it.

**Fixed**

- Agents and shells keep running if the part of the app that draws the window crashes. The
  window comes back with every session where it was; before, all of them were ended.
- A program that prints without stopping (`yes`, a runaway log) can no longer use up memory.
  Okkutsu reads only as fast as it can draw, and Control-C still works at once.
- The Launchpad no longer keeps a processor core busy while it sits idle. Same picture, drawn a
  cheaper way.
- Pasted text cannot smuggle typed commands into a program that expects a paste.
- The last lines a command prints before it exits are no longer sometimes lost.
- A closed tab always gives its terminal back to the system. A shell that ignores being closed
  is ended after two seconds, so no tab can get stuck.
- The Stage refuses the microphone and camera outright, and stops reloading a page that keeps
  crashing.
- Over-long status messages from a program are skipped whole, not cut short and trusted.

**Added**

- Grok Build is recognised next to Claude Code, Codex and OpenCode (started from the New session
  menu and the Launchpad when it is installed).
- VoiceOver can read terminal contents (turned on only while VoiceOver is running). Not yet
  checked by a person using VoiceOver.

**For developers**

- Every push is built and tested on macOS by CI, including a run that crashes the interface on
  purpose. `scripts/selftest.sh` runs the self-test and says what passed.
- The interface can be driven in a browser with a stand-in host (`npm run check`).
- Web packages install from the lock file; the self-test clip is in the repository, so `ffmpeg`
  is no longer needed.

## 0.1.0 — 13 December 2026 (Foundation, not released)

The first working app: real terminals in tabs and splits, the Launchpad, workspaces that come
back on launch, the Stage (docked and floating) for media, Smart Focus quieting media when an
agent needs you, the command palette, Settings, light and dark appearance, and the sleeping-cat
logo. See PRODUCT.md.
