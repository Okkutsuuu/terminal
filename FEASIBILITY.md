# Feasibility

Last updated 14 December 2026. Phase 0 on branch `phase0/feasibility`; what building the app
found since is added below (v0.1 on `feat/v0.1-app`, v0.2 to v0.3 on the working branch).

Everything marked **verified** ran on a real Mac through the spikes in `spikes/`. Everything else
is marked **not verified**, with the reason. Raw results stay local (`spikes/host/results/`,
git-ignored) because they contain machine and account details; the numbers below are copied
from them.

**Development Mac:** Apple M5 Max, 48 GB, macOS 27.2. **Target Mac:** M3, 16 GB. Performance
numbers here are upper bounds until repeated on the target (TESTING.md, procedure P-3).

## Verdict

The proposed stack (Swift host, WKWebView interface with xterm.js 6, native PTYs, separate Stage
web view) works for every core requirement tested. Proceed to Phase 1 with it (DECISIONS.md D-003).
Three findings change the architecture, none of them the design:

1. **Agent state comes from the terminal, natively.** Claude Code and Codex both report working /
   blocked / done over OSC 7501. Okkutsu detects it in the host, before bytes reach the web view.
   Hooks become optional enrichment, not the main path.
2. **The interface web view must not be throttled when hidden.** With WebKit's default scheduling
   an occluded window processed 2.2 MB of output in 47 s; with `inactiveSchedulingPolicy = .none`
   the same took under a second.
3. **No fixed output-coalescing timer.** A 4 ms timer, stretched by App Nap, added 50–100 ms to
   every keystroke echo. Flushing on the next run-loop turn brought it to about 1 ms.

## Results

### Host and packaging

| Check | Result | Status |
|---|---|---|
| Build with Command Line Tools only (no Xcode project) | SwiftPM builds; script assembles a 1.4 MB ad-hoc signed `.app` | Verified |
| Launch through LaunchServices (`open`) | Launches with a clean launchd environment | Verified |
| Launch to interface ready (terminal drawn, PTY spawned) | 342–696 ms across six runs | Verified (dev Mac) |
| Host memory | 30–35 MB physical footprint | Verified (dev Mac) |
| WebKit helper processes | GPU ≈ 115 MB, Networking ≈ 55 MB, interface content ≈ 67 MB, Stage content 150–230 MB with YouTube loaded (RSS, which over-counts shared pages) | Verified (dev Mac) |
| `.dmg`, Developer ID signing, notarization | Not attempted. Notarization needs a paid Apple Developer account | Not verified |

### Terminal engine

| Check | Result | Status |
|---|---|---|
| Real PTY, person's login shell (`-zsh`), `PATH` from their profile | `claude` and `codex` found on the login `PATH`; `opencode` not installed | Verified |
| Spawn to first output | 107–109 ms (unthrottled) | Verified |
| Input and output | Commands run and print; exit status propagates (0) | Verified |
| Resize reaches the PTY | `stty size` reports the new grid after `TIOCSWINSZ` | Verified |
| Renderer | xterm.js WebGL renderer runs in WKWebView at 2× | Verified |
| Synchronized output (DECSET 2026), bracketed paste (2004) | DECRQM answers "recognized"; paste is wrapped in `ESC[200~…ESC[201~` | Verified |
| BEL, OSC 9, OSC 777, OSC 133, title (OSC 0) | All delivered to handlers | Verified |
| Claude Code 2.1.346 and Codex 0.177.1 run unmodified | Both draw their TUIs and quit with Ctrl-C; Codex uses synchronized output (24–46 frames at startup) | Verified |
| Keystroke round trip, interface → PTY → echo → interface | p50 ≈ 1 ms, p95 ≈ 1 ms, through zsh and through raw tty echo (excludes drawing) | Verified (dev Mac) |
| Throughput | 2.2 MB in 0.5–0.7 s (3–4 MB/s). Limited by one bridge call per flush; adequate for agents, slow for very large `cat` output | Verified; tune in Phase 1 |
| Typing latency including drawing; resize smoothness | Needs frame timing in a frontmost window | Not verified |
| Foreground process detection (`tcgetpgrp`) for close confirmation | Works; used to quit agents safely in the self-test | Verified |
| Font metrics | With the system monospace at 14 px and `lineHeight 22/14`, xterm.js cells are 8.5 × 26.5 px, not 8.4 × 22. `lineHeight` is a multiple of the font's own line height and must be calibrated once JetBrains Mono is bundled | Verified (finding) |
| VoiceOver with xterm.js in WKWebView | Not tested | Not verified |

### Agent events and Smart Focus

| Check | Result | Status |
|---|---|---|
| OSC 7501 from Claude Code | Sends `OSC 7501;?`; after Okkutsu's native reply, reports `blocked` (kind permission, "trust this folder"), `clear`. The research harness also captured `working`, `blocked` for a tool permission, `done`, `idle` in real turns | Verified |
| OSC 7501 from Codex | Reports without a query: `blocked` (kind question, update prompt), `idle`, `clear`; harness captured `working`, `blocked` permission, `done` | Verified |
| Native detection in the host | Scanner in the PTY read path answers the query and reports states, BEL and OSC 9/777 | Verified |
| Claude Code hooks with `--settings` | Fire in `-p` and TUI, merge with the person's hooks, inherit `OKKUTSU_SESSION_ID` | Verified (spikes/agent-events) |
| Codex `notify` with `-c` | Works, including `codex exec`; also fires for a hidden title turn; replaces the person's own `notify` | Verified (spikes/agent-events) |
| Codex hooks per invocation | Only with `--dangerously-bypass-hook-trust`, which Okkutsu will not use | Verified (rejected) |
| OpenCode | Not installed; docs only | Not verified |
| Smart Focus: agent blocked → media suspended → released | Claude `blocked` (permission) suspended playing Stage media 1 ms after the bytes arrived; `clear` released it and it played again. Codex `blocked` (question): 2 ms, released on `clear`. While suspended the page itself reports `paused` with a frozen clock | Verified |
| Media the person paused stays paused | Pause, then suspend and release: still paused | Verified |
| System notification from Okkutsu | Not tested (an ad-hoc signed app may need extra steps) | Not verified |

Full agent research: [spikes/agent-events/REPORT.md](spikes/agent-events/REPORT.md).

### Stage and media

| Check | Result | Status |
|---|---|---|
| Isolation: page's own script world | `typeof window.webkit` is `undefined`; neither the Stage nor the interface handler is visible | Verified |
| Isolation: Okkutsu's control world | Its handler is visible only there and reports title, URL, playing, muted, size | Verified |
| Page fetch of `okkutsu://app/…` | Fails (`TypeError`) | Verified |
| Page navigation to `okkutsu://` | Cancelled by the Stage's policy | Verified |
| Page navigation to `file://` | Did not happen (URL unchanged); WebKit refused it before the policy delegate was asked | Verified |
| Interface accepts only its own frame | 0 rejected messages in normal use; validation code in place | Verified (no attack attempted from a frame) |
| WebKit media API (any site) | playing → `pauseAllMediaPlayback` → paused; `setAllMediaPlaybackSuspended` → suspended → playing | Verified |
| Mute | Setting `muted` from the isolated world works; WebKit has no public page-mute call | Verified |
| Playback while the Stage view is hidden | Keeps playing | Verified |
| Float and dock | Moving the live web view into an `NSPanel` (floating level, all spaces, full-screen auxiliary) and back keeps playing | Verified |
| Floating over another app's full-screen space; drag, resize, corner snapping | Panel behaviour set, not exercised with a full-screen app; drag/resize/snap not built yet | Not verified |
| Snapshot of the Stage includes video frames | Yes; overlays can show a still of the Stage while the live view is hidden | Verified |
| YouTube watch page, signed out | Loads and plays: main video's clock advanced 3.8 s → 7.8 s in 4 s at 854 × 480; title read from the page | Verified |
| YouTube consent wall (EU) | None shown from this network; may appear elsewhere and must be handled by the person | Not verified |
| YouTube embed URL opened on its own | Renders nothing. The Stage uses watch pages, not embeds | Verified (rejected) |
| Instagram Reels, signed out | Page loads; videos did not start (paused at 0) | Not verified (playback) |
| Google sign-in in the Stage | Sign-in page loads. Google documents blocking embedded web views; the block appears after an account is entered, which the spike does not do | Not verified |
| Browser fallback: open in the person's browser | `NSWorkspace.open` is standard; not exercised in the spike | Not verified |
| "Playing in Chrome" control (extension + native messaging) | Not attempted; requires installing a Chrome extension | Not verified |
| Persistent Stage sign-ins (`WKWebsiteDataStore(forIdentifier:)`) | Spike used a non-persistent store | Not verified |

#### The sites of v0.2 (14 Dec 2026)

What is known about each site the Stage lists (D-041), and where it comes from. "Mac" means a
recorded run on a Mac; everything else is the site's or WebKit's own published statement, or
not known yet. Nothing here was tried signed in: that needs the owner's own accounts.

| Site | Opens as | Known | To record on the Mac |
|---|---|---|---|
| YouTube | The site itself | Watch pages play signed out; pause, mute and suspension hold (Mac, v0.1 and again v0.2). Shorts, first look (Mac, v0.2, window covered): a video is there signed out and stops on pause, but WebKit's own playback state does not follow ("playing" after the pause), so Okkutsu could not say truthfully whether it is paused. Second look, window in sight: pause, mute, hold and release all worked and the state followed. Google refuses sign-in in embedded web views and names the browser as the way (Google's own post, 2021) | Shorts a third time before any "tested" mark: whether pause holds when the page moves to the next one |
| Instagram, Reels | The site itself | Reels page loads signed out; videos did not start (Mac, Phase 0) | Signed in: playback, and whether its own sign-in form works in a web view |
| TikTok | The site itself | First look (Mac, v0.2, window covered): no video when the page had loaded signed out; a first pause did not hold. Second look, window in sight: `/explore` plays a video signed out behind a page titled "Log in"; pause, mute, hold and release all worked | A third run before any "tested" mark; signed in |
| Twitch | The site itself | First look (Mac, v0.2, window covered): a video element of no size and nothing playing, signed out. Second look, window in sight: the front page's live channel plays signed out; pause, mute, hold and release worked, but WebKit's own playback state said "paused" twice while the video played | A third run, reading what Okkutsu itself shows (`shown_as_playing`), before any "tested" mark |
| X | The site itself | Not known. Most of it needs an account | Signed in only |
| Reddit | The site itself | Not known | Signed out: videos in the feed |
| Spotify | The site itself (`open.spotify.com`) | Its web player needs the browser's protected-media path. WebKit has an open report that a web view on Mac Catalyst is not given FairPlay through it (bugs.webkit.org 284841); for an AppKit app it is not known | Does a track play at all in the Stage. If not, the record says so and the Stage is not changed to make it |
| Any site: a window opened by script | Not opened (D-043) | The Stage says so. Whether WebKit counts a script run from the host as a click, which the self-test relies on, is checked in CI | |
| Any site: two accounts | A profile each (D-042) | `WKWebsiteDataStore(forIdentifier:)` is WebKit's published way (macOS 14). Separation and removal are checked in CI and on the Mac with a local page | With a real site: two accounts signed in at once |
| Any site: its name in the Stage | From the page that has arrived (D-045) | WebKit's `url` for a web view already names a page whose load has only started. Read from WebKit's own behaviour and its source, and shown on the Mac and in CI (14 Dec 2026): a page that starts a load which never arrives leaves the Stage with the first page's name and address | Nothing more |
| Any site: screen sharing | Never granted by Okkutsu | A page in the Stage has no `navigator.mediaDevices` at all, so it is offered neither capture nor screen sharing (Mac and CI, 14 Dec 2026, the self-test's `stage_page_screen_share`) | Nothing more |
| Any site: a page that is not https | Not loaded | macOS refuses it for the app before anything is sent; the Stage stays on the page before and says why (Mac, 14 Dec 2026) | Nothing more |

## Found while building the v0.1 app (13 Dec 2026)

Checked with the app's self-test on the development Mac (TESTING.md, A-2).

| Finding | Effect | Status |
|---|---|---|
| YouTube pause and play from Okkutsu's isolated world hold; the time stops while paused | Pause offered for YouTube (D-018) | Verified (dev Mac, signed out) |
| YouTube's player puts back its own volume state after a pause, undoing an element-level mute | Okkutsu re-applies its mute unless the person just used the page; mute then held through pause and play | Verified (dev Mac, signed out) |
| WebKit's media suspension stops YouTube and releasing it restarts it | Smart Focus "Pause" works on YouTube | Verified (dev Mac, signed out) |
| From the Stage's page world: no `okkutsu` or `stage` message handler, no `__okk`, and `okkutsu://app/` cannot be fetched | Security boundary holds in the app, not only the spike | Verified (dev Mac) |
| WebKit holds `requestAnimationFrame`, and so xterm.js drawing, while the window is covered | Interface renders on a timer (D-020); the self-test keeps its window visible and records it | Verified (dev Mac) |
| A native view draws over HTML in the same window | Overlays cover the docked Stage with a still picture (D-016) | Verified (dev Mac) |

## Found while building v0.3 Orchestration (14 Dec 2026)

About git, each checked with the real git in a throwaway repository (git 2.43 on Linux, and
the same tests on macOS 26 in CI; TESTING.md A-8).

| Finding | Effect | Status |
|---|---|---|
| `git merge`, and `git merge-tree` unguarded, run a repository's own `merge.<name>.driver`, and `git merge` obeys `merge.autoStash`, `branch.<name>.mergeOptions`, `gpg.program` and `merge.ff` from the shared settings every working copy can write | Work is brought in with `git read-tree -m -u`, which reads none of them; a repository that names a merge program is not merged by Okkutsu (D-048) | Verified, with a test for each setting |
| `git read-tree -m -u HEAD <tree>` refuses to overwrite a changed or untracked file, and replaces a file git ignores without a word | Okkutsu looks for ignored files in the way first and refuses itself | Verified |
| The same command keeps what is already staged and is in neither tree | Two working copies can be brought in one after the other, each beside the other's | Verified |
| `git merge-tree --write-tree` (git 2.38) works out a merge, conflicts included, without touching any folder | "Fits your branch" is said before anything is staged; an older git gets no answer and nothing is brought in | Verified on 2.43; an older git not tried |
| Git starts a filter's `process` program in place of `clean` and `smudge` wherever one is named, at any level of settings; an empty `process` line switches the filter off altogether | The person's Git LFS is left whole or switched off whole, never half (D-033, amended) | Verified, after one CI round that had it wrong |
| `git status` runs a clean filter only when it must read a file again; a changed size alone is not a reason | A test of "git runs the filter here" has to change a file's content at the same size | Verified, the same way |
| A worktree's own `core.worktree` or a tag named like a branch can point a commit somewhere else | Commits are made by id, in the copy's own folder, after checking where its settings point | Verified |

Not about git: a brief reaches an agent in Native Mode as the first message on its command
line, which programs of the same user can read. A report file's name is in it (SECURITY.md,
"Known risks").

## What this changes in DESIGN.md

Nothing visual. Two behaviours are now specified by evidence:

- Smart Focus "pause" is implemented as WebKit media suspension, so releasing it restarts only what
  was playing. Pause, Mute, Notification only and Disabled remain the person's choices.
- The Stage platform list starts with YouTube (verified). Instagram is listed only as signed-out
  browsing with its own controls until playback is verified; it is not shown with pause or mute.

## Next checks (before or during Phase 1)

1. Repeat the self-test on the target M3 / 16 GB, frontmost window (TESTING.md P-3).
2. Manual: sign in to YouTube in the Stage; record whether Google refuses (TESTING.md P-4).
3. Manual: Instagram signed in; does playback start (P-4).
4. Floating panel over a full-screen app; drag, resize, snap (Phase 3).
5. OpenCode: install, capture with `spikes/agent-events/tools/pty_capture.py`.
6. System notifications from an ad-hoc signed build.
7. Throughput: adaptive coalescing and binary transfer; target ≥ 20 MB/s without hurting latency.
