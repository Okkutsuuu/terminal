# v0.1 audit

An engineering and security review of Okkutsu Terminal v0.1 as it stood at commit `b281bd5`
(`feat/v0.1-app`), done on 13 December 2026 before any v0.2 work. Every finding that could be
fixed without the owner was fixed in v0.1.1; the rest are listed with what they need.

## How it was done

1. All of `app/` was read: the Swift host, the C PTY wrapper, the interface, the build script,
   the self-test, and the project documents.
2. v0.1 was built and run on the development Mac (M5 Max, 48 GB, macOS 27.2) for a baseline:
   build, 64 of 64 self-test checks, 27 Swift and 21 interface unit tests, and process
   measurements with the app idle.
3. Each suspected defect was either reproduced (a test or a measurement), confirmed by reading
   the code path end to end, or left marked as suspected.
4. Fixes were written with a test for each, then run on macOS 26 in CI and on the development Mac.

Severity: **Critical** (data loss or a security boundary broken in normal use), **High** (work
lost, or the app unusable in a realistic situation), **Medium** (wrong behaviour with a
workaround or a narrow trigger), **Low**, **Informational**.

Status: **verified** (reproduced, measured, or the code path leaves no doubt), **suspected** (the
code allows it; not reproduced), **platform limit**, **not verified** (needs a person, a device or
an account).

No Critical finding. The security boundary of v0.1 (remote pages cannot reach the bridge, the
PTYs or the interface) held under review and under the self-test's probes.

## Findings

| # | Severity | Finding | Status | In v0.1.1 |
|---|---|---|---|---|
| A-01 | Medium | A session's terminal descriptor could stay open after the session ended | Verified by test: 4 of 40 left open on macOS 27.2, 2 of 40 on macOS 26 | Fixed |
| A-02 | High | When WebKit's process for the interface died, every session was hung up | Verified in code; the new behaviour verified on macOS 26 | Fixed (D-022) |
| A-03 | High | No flow control: fast output grew memory without limit | Verified in code; the new behaviour verified on macOS 26 | Fixed (D-023) |
| A-04 | High | The idle Launchpad kept WebKit's GPU process at about 80 % of a core | Verified by measurement on the development Mac | Fixed (D-024) |
| A-05 | Medium | Pasted text could end its own bracketed paste and arrive as typed input | Verified in xterm.js 6.0.0 and by test | Fixed |
| A-06 | Medium | Writes to a PTY were blocking; a program that stopped reading could stall closing | Suspected | Fixed |
| A-07 | Medium | An exit could be reported before the last output was read | Verified in code; covered by a test now | Fixed |
| A-08 | Medium | A descriptor or process id could be used after it was closed or reaped | Suspected (a race) | Fixed |
| A-09 | Medium | The Stage did not refuse microphone and camera requests itself | Verified in code; refusal verified on both Macs | Fixed |
| A-10 | Low | A Stage page that crashed its process was reloaded without limit | Verified in code | Fixed |
| A-11 | Low | A shell that ignored hang-up left a tab that could not be closed | Verified by test | Fixed |
| A-12 | Low | Output arriving before a terminal view existed was buffered without limit | Verified in code | Fixed (by A-03) |
| A-13 | Low | The documented interface test command fails on Node 22 and later | Verified | Fixed |
| A-14 | Low | The build installed web packages without the lock file | Verified in code | Fixed |
| A-15 | Low | Terminal contents were not offered to VoiceOver | Verified in code; the fix is not verified with VoiceOver | Changed, not verified |
| A-16 | Low | Agents are detected by program name only | Verified in code | Open: v0.2 |
| A-17 | Low | The scanner read an over-long status sequence as if it were complete | Verified by test | Fixed |
| A-18 | Informational | Status reports in output can be written by any program | By design | Documented |
| A-19 | Informational | The Stage can open `http://` and local-network addresses | Verified in code | Open: v0.2 Stage work |
| A-20 | Informational | The app is signed ad hoc and not notarized | Platform limit without an Apple Developer account | Needs the owner |
| A-21 | Informational | GitHub's default branch is the design branch, not `main` | Verified | Needs the owner |
| A-22 | Informational | Errors from script calls into the interface are ignored | Verified in code | Accepted |
| A-23 | Informational | Not checked on the target Mac (M3, 16 GB) or on macOS 14 and 15 | Not verified | Needs a device |

### A-01 Descriptor left open (Medium, verified)

`PTYSession` closed its descriptor in the read source's cancel handler through a weak reference
to itself. When the process exit was handled first, the owner released the session, and the
handler then found nothing to close. `PTYLeakTests` starts 40 short sessions and counts open
descriptors before and after. Against the v0.1 code it fails: 4 left open on the development Mac
(18 against 14, the same in three runs) and 2 on macOS 26 in CI; the rate depends on timing.
Against v0.1.1 it passes on both. A long-running window that
opens and closes many tabs would slowly approach the process's descriptor limit, after which new
terminals fail to start.

Fix: the descriptor belongs to one small object (`Channel`) that the read source keeps alive, and
is closed exactly once in its cancel handler, whatever happens to the session object.

### A-02 Interface process death ended every session (High, verified)

`webViewWebContentProcessDidTerminate` hung up all sessions and reloaded the interface. WebKit
ends a content process on its own crash and under memory pressure, so an agent in the middle of a
long task could be killed by something unrelated to it. Fixed as D-022. The self-test's crash run
ends the interface's process on purpose and checks that both shells are the same processes
afterwards, the layout and focus are back, the screens are drawn again and the programs were told
to redraw: 11 of 11 on macOS 27.2 and on macOS 26.

### A-03 No flow control (High, verified)

The host read each PTY as fast as it could and queued everything for the web view. With `yes`
running, the queue, WebKit's message queue and xterm.js's write buffer all grow until something
is killed. Fixed as D-023. The self-test floods a shell for three seconds and checks that the
backlog stayed under the limit, that Control-C got the prompt back (0.13 s on both Macs) and that
the host's memory stayed flat (1 MB of growth); a unit test checks that reading pauses when the
terminal does not keep up and resumes when it does. Throughput is unchanged (18.5 to 19.6 MB/s
against 18.5 before).

### A-04 Idle Launchpad load (High, verified by measurement)

| Launchpad idle and frontmost, development Mac | GPU process | Web content | Host | Memory, all three |
|---|---|---|---|---|
| v0.1 | 82.0 % CPU, 313 MB | 3.4 %, 89 MB | 0.5 %, 26 MB | 432 MB |
| v0.1 with the ring animation turned off | 0 %, 22 MB | 0 %, 54 MB | — | 105 MB |
| v0.1 with the animation on and the mask removed | 13.2 %, 334 MB | 7.7 % | — | — |

The animation was the whole load and the mask most of it. Fixed as D-024. v0.1.1 on the same
Mac, first measurement: GPU process 3.3 % and 219 MB, web content 3.8 %, host 4.5 %; 11.6 % of a
core in all against 86 %, and nothing at all when another app is in front.

Corrected 14 Dec 2026: measured again on the finished v0.1.1 build, the idle Launchpad was at
about 6 % of a core in all, with the host at 0.6 %. The first measurement's 11.6 % and its
host share of 4.5 % did not repeat, so the host's share did not rise as first written
(RELEASE-READINESS.md carries the same correction).

### A-05 Paste could end itself (Medium, verified)

With bracketed paste on, a terminal wraps pasted text in start and end markers so the program
knows it was pasted, not typed. xterm.js 6.0.0 does not remove an end marker that is inside the
text. Text copied from a web page (which can hide it) could therefore end the paste early and
have its remainder read as typed keys, a known way to run a command in someone's shell. Fixed:
`sanitizePaste` removes every end marker (both spellings, repeatedly, so removing one cannot form
another) on every paste path. Unit tests, a browser check, and on macOS the self-test pastes such
text into `cat -v` and checks that one paste arrives.

### A-06 to A-08 Ending a session (Medium)

- **A-06 (suspected).** PTY writes were blocking. If a program stopped reading its input while a
  large paste was being written, the write queue stalled, and closing the descriptor waited on
  that queue. The descriptor is now non-blocking and a full buffer is retried while the session
  is open.
- **A-07 (verified in code).** The exit handler ran on the main queue while output could still
  be unread, so the last lines of a command that prints and exits could be dropped. The exit is
  now reported after the process has ended and the terminal has been read to its end.
- **A-08 (suspected).** `closed` was read on the main thread while the close happened on another
  queue, so a resize or a foreground-process query could act on a descriptor number that had just
  been given to a different session; and a hang-up after the process was reaped could signal a
  recycled process id. Every use of the descriptor now happens under the owner's lock, and nothing
  is signalled once the exit has been seen.

### A-09, A-10 Stage (Medium, Low)

The Stage's delegate did not answer media-capture requests, which leaves the decision to
WebKit's default prompt. v0.1's rule is that the Stage never gets the microphone or camera, so
the request is now denied directly; the self-test asks from a Stage page and checks the refusal.
A page that crashes its process twice within ten seconds is no longer reloaded.

### A-15 VoiceOver (Low, changed but not verified)

xterm.js draws to a canvas, so VoiceOver had nothing to read in a terminal. v0.1.1 turns on
xterm.js's screen-reader mode while VoiceOver is running. That this reads well in practice has
not been checked by a person with VoiceOver on.

### A-16, A-18 Trusting what a program says about itself

Agents are found by looking for `claude`, `codex`, `opencode` and `grok` on the login `PATH`, and
status comes from sequences that any program in the session can print. Both are only used for
display and for quieting media, never to approve or run anything, so the worst case is a wrong
label or an unwanted pause. v0.2 asks each program for its version before offering it and keeps
status display-only (SECURITY.md).

## Reviewed and found sound

- The bridge accepts messages only from the main frame of `okkutsu://app`; others are refused and
  counted. The interface's Content Security Policy allows no network, no inline script, no frames.
- The Stage page's own world sees no message handler, none of Okkutsu's controls, and cannot fetch
  the app's files (probed on every self-test run).
- Terminal output is never put into the page as HTML. Links open only as `http(s)`, in the
  person's browser, after a click.
- Okkutsu writes to a PTY only what the person typed or pasted and the terminal's own protocol
  replies. Nothing answers an agent's prompt.
- Settings and state files hold no terminal contents, and unknown or wrongly typed settings are
  dropped on load.
- No telemetry, no network use by the host itself.

## Compatibility

| | State |
|---|---|
| macOS 27.2, Apple M5 Max, 48 GB (development Mac) | v0.1 and v0.1.1 fully checked (RELEASE-READINESS.md) |
| macOS 26, GitHub-hosted Apple silicon runner (virtual, no GPU) | v0.1.1: build, 53 Swift tests, 33 interface tests, self-test 71 of 71, crash run 11 of 11 |
| macOS 14 and 15 | Not verified. The package's minimum is macOS 14; nothing newer is known to be required |
| Target Mac: M3, 16 GB | Not verified |
| Intel Macs | Not supported (PRODUCT.md) |
| Claude Code 2.1.346, Codex 0.177.1 | Status reports seen in Phase 0; installed and signed in on the development Mac |
| Grok Build 2.0.21 | Installed and signed in; reports status as `app=grok`; added to the catalog in v0.1.1 |
| OpenCode | In the catalog; not installed on the development Mac, so not checked |
| xterm.js 6.0.0, WebGL renderer | In use on both Macs |
