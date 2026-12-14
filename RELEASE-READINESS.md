# Release readiness

One section per version: what was verified and where, the measurements, the known limits, and
what only the owner can do. Numbers are measured, never estimated; where something was not
measured it says so.

## v0.1.1 (13 December 2026)

**State: ready as a local build. Not ready for public release** (signing and the items under
"Needs the owner").

### Verified

| Check | Development Mac (M5 Max, 48 GB, macOS 27.2) | CI Mac (macOS 26, virtual, no GPU) |
|---|---|---|
| Build, app and disk image | Pass. App 2.9 MB, disk image 1.5 MB, no compiler warnings | Pass |
| Swift tests | 53 of 53 | 53 of 53 |
| Interface unit tests | 33 of 33 | 33 of 33 |
| Self-test (TESTING.md A-2) | 72 of 72, no interface errors, no rejected messages | 71 of 71 (one check became a recorded number in between) |
| Interface process ended on purpose | 11 of 11: same shells, layout, grid and focus back | 11 of 11 |
| Restore across two launches | 2 of 2, then 5 of 5 | not run |
| The v0.1 descriptor leak, with the new test on the old code | Fails as it should: 4 of 40 left open, three runs | Fails as it should: 2 of 40 |
| Interface in Chromium with a stand-in host (A-5) | — | 28 of 28 (Linux; not macOS verification) |

The development Mac ran commit `cb6637b` plus three small fixes that are in the branch since.

### Measurements (development Mac, v0.1.1 against v0.1)

| | v0.1 | v0.1.1 |
|---|---|---|
| Interface boot | 209 to 315 ms | 227 ms |
| Keystroke echo, median / p95 | 1 ms / 3 to 5 ms | 1 ms / 2 to 4 ms |
| Throughput, 9.4 MB through the PTY and the terminal | 8.7 to 18.5 MB/s | 18.5 and 19.6 MB/s |
| Launchpad idle, in front: GPU process | 82.0 % CPU, 313 MB | 3.3 % CPU, 219 MB |
| Launchpad idle, in front: web content | 3.4 %, 89 MB | 3.8 %, 91 MB |
| Launchpad idle, in front: host | 0.5 %, 26 MB | 4.5 %, 26 MB |
| Launchpad idle, in front: all three | 86 % of a core, 432 MB | 11.6 % of a core, 340 MB |
| Launchpad idle, another app in front | not measured | 0.0 % in every process, 131 MB |
| One shell idle, in front | not measured | host 1.4 %, web content 1.3 %, GPU 0.3 %; 536 MB (GPU process 387 MB) |
| One shell idle, another app in front | not measured | 175 MB (GPU process 33 MB) |
| Three seconds of `yes` | not measured (no flow control) | reading paused, backlog 46 KB at the sample, host memory +1 MB, Control-C to prompt 0.13 s |
| Open descriptors, one shell | not measured | 54, and 56 after 20 s |

Flow control cost nothing measurable in throughput or latency. The Launchpad's idle load fell by
about seven times. The host's own share rose from 0.5 % to 4.5 %: the orbit is now ten canvas
updates a second, and each one is a commit the host takes part in. That is the largest remaining
idle cost and is looked at again with Orbital Motion (v0.2.1), which reworks the orbit.

Not measured yet: video playing, an agent working with video playing, the floating Stage, many
sessions, repeated project switching, a session of several hours, GPU utilization. Nothing was
measured on the target M3 with 16 GB.

### Known limits

- Scrollback older than the last 512 KB of a session is lost if the interface's process dies.
- The VoiceOver change (terminal contents readable) has not been checked by a person.
- Agents are recognised by program name (AUDIT-V0.1.md A-16).
- The app is signed ad hoc: another Mac shows the Gatekeeper warning on first launch
  (TESTING.md A-1 has the steps). Nothing in the build weakens Gatekeeper.
- CI names GitHub's actions by version tag; pin them to commit hashes before a public release.

### Needs the owner

1. An Apple Developer account for Developer ID signing and notarization.
2. A run on the target M3 / 16 GB, and the hands-on checks in TESTING.md A-4 (VoiceOver, signed-in
   YouTube and Instagram in the Stage, the floating Stage over a full-screen app).
3. Merging: v0.1.1 is stacked on the v0.1 pull request; `main` is untouched.
4. GitHub's default branch is still the design branch (D-002).

### Rollback

v0.1.1 changes no stored format: `settings.json` and `state.json` are read and written as in
v0.1, so going back to a v0.1 build needs nothing.
