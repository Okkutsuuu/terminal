# Progress

Read this first when picking up the work. Last updated 13 December 2026.

## Where things stand

**Phase 0 (feasibility): core checks done on the development Mac.** Stack accepted: native Swift
host + WKWebView interface with xterm.js 6 + forkpty PTYs + separate isolated Stage web view
(DECISIONS.md D-003 to D-012). Evidence in FEASIBILITY.md.

| Area | State |
|---|---|
| Repository | `main` created from the approved design commit and pushed; design branch kept; Phase 0 on `phase0/feasibility` |
| Terminal engine | Verified: PTY, login shell, resize, Claude Code and Codex, ~1 ms keystroke round trip, 3–4 MB/s |
| Agent events | Verified: OSC 7501 from Claude Code and Codex, detected natively; hooks researched |
| Smart Focus | Verified end to end: blocked → media suspended in 1–2 ms → released on clear |
| Stage | Verified: isolation, WebKit media control, float/dock, YouTube signed-out playback. Not verified: Google sign-in, Instagram playback, floating over full-screen apps |
| Security boundary | Verified in the spike; written up in SECURITY.md |
| Production app | Not started (`app/` does not exist yet) |

## Next

1. Owner: confirm switching GitHub's default branch to `main` (DECISIONS.md D-002).
2. Owner: P-4 manual Stage checks (YouTube sign-in, Instagram) and, when possible, P-3 on the
   target M3 (TESTING.md).
3. Phase 1 skeleton (ROADMAP.md): `app/` package, interface bundle built from the Zero Gravity
   tokens, one session, settings store, bundled fonts (calibrate xterm.js `lineHeight` for 22 px
   rows), `.dmg` packaging. Port from the spike: CPTY, PTYSession, SignalScanner (with unit tests),
   UIBridge, StageController, SmartFocus.
4. Run gstack planning/review (plan-eng-review) on the Phase 1 plan before building it.

## Notes for whoever continues

- The spike is throwaway code that proved the approach; port deliberately, with tests, rather than
  copying it wholesale.
- Agent TUIs write their own config (Codex added a tip counter to its config on first launch).
  Okkutsu must never rely on agent config staying untouched, and must never edit it without consent.
- When the self-test runs behind other windows, it sets `window_visible: false`; latency numbers
  from such runs still describe the pipeline because the test exempts itself from App Nap.
- Results under `spikes/host/results/` contain personal paths and prompts; they are git-ignored.
