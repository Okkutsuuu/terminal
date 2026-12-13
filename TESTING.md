# Testing

Last updated 13 December 2026. Findings live in [FEASIBILITY.md](FEASIBILITY.md); this file says
how to reproduce them and what still needs a person or a different Mac.

**Rule.** Only results from a real Mac count as macOS verification. Headless or cloud Chromium
renders of the interface are useful for layout, not for terminal, media or windowing behaviour.

## Where things were verified

| Machine | What ran | When |
|---|---|---|
| Development Mac: M5 Max, 48 GB, macOS 27.2 | P-1, P-2 (six self-test runs), P-5 | 13 Dec 2026 |
| Target Mac: M3, 16 GB | Nothing yet | — |

## P-1 Build the host spike

Requirements: Apple Silicon, macOS 14+, Command Line Tools (Swift 6), Node, `ffmpeg` (for the
synthetic test clip only).

```bash
spikes/host/build.sh
```

Produces `spikes/host/build/OkkutsuSpike.app` (ad-hoc signed, about 1.4 MB). Open it without
arguments for an interactive terminal; the Stage stays empty in that mode.

## P-2 Automated self-test

```bash
cd spikes/host && mkdir -p results/run && open -W -n build/OkkutsuSpike.app --args --selftest --results "$PWD/results/run" --scratch "$TMPDIR"
```

A window opens for about two minutes. It runs your login shell, then `claude` and `codex` (no
prompt is sent, so no model is called; each is quit with Ctrl-C after checking the foreground
process), and loads YouTube, Instagram and Google's sign-in page in the Stage with sound muted.
Use a scratch folder outside any project so the agents show their normal trust screens.

Output: `results/run/results.json` plus PNG snapshots. Results are git-ignored because they
contain your prompt, paths and machine details.

| Field | Meaning | Pass |
|---|---|---|
| `startup_ms_to_ui_ready` | Launch to terminal drawn and PTY spawned | < 1000 |
| `terminal_checks.echo`, `initial_size_matches`, `resize_reaches_pty` | PTY basics | `true` |
| `terminal_checks.decrqm_replies` | `?2026;2$y`, `?2004;2$y` mean recognized | both present |
| `terminal_checks.signals_seen` | BEL, OSC 9, 777, 133, title reached the page | all five |
| `terminal_checks.keystroke_echo_ms_tty` | Round trip through Okkutsu only, excluding drawing | p95 < 5 |
| `terminal_checks.throughput` | 2.2 MB of `seq` output | `ok`, record MB/s |
| `terminal_checks.agent_*` | Rendered, returned to shell, Ctrl-C presses | `rendered` and `returned_to_shell` |
| `native_signals` | OSC 7501 states detected in the host | Claude and Codex `blocked` appear |
| `smart_focus` | blocked → `suspended`, clear → `released` + `playing` | as described |
| `stage.neutral_video.page_world_sees_*` | Isolation | all `undefined` |
| `stage.neutral_video.page_fetch_of_app_scheme` | Isolation | starts with `blocked` |
| `stage.neutral_video.manual_pause_survives_suspend_release` | Person's pause respected | `paused` |
| `stage.youtube_watch.main_video_t0/t4s` | Real playback | `t` grows by about 4 |
| `terminal_steps[].window_visible` | Whether the window was on screen | record it |
| `memory` | Host footprint and new WebKit processes | record it |

Flags: `--default-scheduling` reproduces WebKit's default throttling of a hidden interface (D-008);
`--allow-app-nap` lets App Nap coalesce timers (D-009).

## P-3 Target Mac run (M3, 16 GB) — to do

1. Build (P-1) and run P-2 three times with the window frontmost and nothing else heavy running.
2. Record `startup_ms_to_ui_ready`, `keystroke_echo_ms_*`, `throughput`, `memory` in this file.
3. Open the app interactively, run `claude` in a real project, work for ten minutes with a YouTube
   video playing in another app; note any typing lag, dropped frames or fan noise.
4. Activity Monitor: memory of `OkkutsuSpike` plus its WebKit processes.

## P-4 Manual Stage checks — to do, needs the owner's accounts

Do these by hand; the spike never enters credentials.

1. YouTube signed in: in a build where the Stage is interactive, open YouTube, choose Sign in,
   enter your account. Record whether Google refuses ("This browser or app may not be secure")
   and at which step. Expected: refused (DESIGN.md section 18); the fallback is the browser.
2. YouTube consent wall: note whether a consent page appears in your region and that the Stage
   lets you answer it.
3. Instagram signed out and signed in: does a reel start playing, with sound, and does
   `requestMediaPlaybackState` report it.
4. Browser fallback: "Open in browser" opens the same URL in your default browser.

## P-5 Agent event capture

`spikes/agent-events/tools/pty_capture.py` runs an agent in a real PTY, optionally answers the
OSC 7501 query, follows scripted keystrokes and logs every OSC sequence. Commands and caveats are
in [spikes/agent-events/REPORT.md](spikes/agent-events/REPORT.md). Model calls cost the account
owner; keep prompts tiny and runs few.

To do: OpenCode once installed; `blocked:kind=question` from Claude (AskUserQuestion);
`StopFailure`.

## Production test plan (from Phase 1)

- Unit tests for the signal scanner (split sequences across reads, both terminators, base64
  messages, the `?` reply) and the presence state machine (idempotent, duplicate events).
- The P-2 self-test becomes an integration test target of the app, runnable on any developer Mac.
- Security regression checks run on every build: Stage page world sees no `window.webkit`; app
  scheme unreachable from the Stage; interface refuses messages from non-main frames.
