# Tooling

What the build, the tests and CI use, and at which versions. Last updated 14 December 2026.
Change a version here in the same commit that changes it in the code.

## To build and run

| Tool | Version | Used for | Notes |
|---|---|---|---|
| macOS | 14 or later, Apple silicon | Running the app | Built and checked on 27.2 (development Mac) and 26 (CI) |
| Swift | 6 (6.4.2 on the development Mac) | The host, with Swift Package Manager | Command Line Tools are enough; Xcode is not required |
| Node.js | 22 or later (26 on the development Mac, 24 in CI) | Installing the web packages; interface tests | Not part of the app |
| npm | with Node | `npm ci` from `app/package-lock.json` | Versions are exact in `package.json` |
| Python 3 | the system's | `scripts/selftest-summary.py`, `scripts/ci-annotate.py` | Standard library only |

## Bundled in the app

| Package | Version | Licence | What it is |
|---|---|---|---|
| `@xterm/xterm` | 6.0.0 | MIT | The terminal emulator |
| `@xterm/addon-webgl` | 0.19.0 | MIT | GPU drawing for the terminal |
| `@xterm/addon-unicode11` | 0.9.0 | MIT | Character widths |
| `@xterm/addon-search` | 0.16.0 | MIT | Find |
| `@xterm/addon-web-links` | 0.12.0 | MIT | Clickable links |
| `@fontsource-variable/hanken-grotesk` | 5.3.1 | OFL-1.1 | Interface typeface (DESIGN.md 21), as a variable web font |
| `@fontsource/fragment-mono` | 5.3.1 | OFL-1.1 | The interface's caption typeface |
| `@fontsource/jetbrains-mono` | 5.3.1 | OFL-1.1 | Terminal typeface |
| `geist` | 1.10.0 | OFL-1.1 | Two font files for the floating Stage's bar, which AppKit draws. Not used by the interface since D-053 |

The build copies the licence files of xterm.js and of all four typefaces into the app.

## For testing only

| Tool | Version | Used for |
|---|---|---|
| XCTest | with Swift | `swift test` (206 cases with v0.2, 207 with v0.2.1, 231 with v0.3) |
| Node's test runner | with Node | `npm test` (71 cases with v0.2, 76 with v0.2.1, 108 with v0.3, 114 with the rules for the acceptance runs' answers) |
| Playwright with Chromium | 1.66.0 in CI | `npm run check`: the interface with a stand-in host, 193 checks with v0.2, 235 with v0.2.1, 312 with v0.3 (TESTING.md, A-5). Installed on demand, never a dependency of the app |
| Node.js, again | as above | Runs the stand-in agent (`app/Tests/fixtures/fake-acp-agent.mjs`) that the Swift tests and the self-test talk to over the Agent Client Protocol. No package of its own |
| git | the system's (2.31 or later for reading a repository; SECURITY.md) | `ContinuityTests`, `OrchestrationTests` and the self-test make throwaway repositories |
| `ffmpeg` | any | Only to remake `app/test-media/clip.mp4`; not needed to build or test |

## Protocols and system interfaces (v0.2)

Nothing here is bundled or downloaded; these are what the code is written against.

| Interface | Version | Used for |
|---|---|---|
| Agent Client Protocol | wire `protocolVersion` 1; shapes read from `@agentclientprotocol/sdk` 2.15.0 | Unified Mode (`ACPConnection`, `UnifiedSession`). A newer wire version is refused in plain words |
| WebKit website data stores by identifier | macOS 14 | One store for each Stage profile (D-042) |
| WebKit content worlds, `callAsyncJavaScript` | macOS 11 | The Stage's control script; the picture helper |
| CoreGraphics and ImageIO encoders | the system's | Writing PNG and JPEG from pixels (`PictureEncoder`). Never used to open a picture someone gave (D-038) |
| Network framework proxy configuration on a data store | macOS 14 | A proxy that leads nowhere for the picture helper. Its effect is not verified yet |

## CI

`.github/workflows/ci.yml` on GitHub Actions (DECISIONS.md D-025).

| | |
|---|---|
| Runners | `macos-26` (Apple silicon) for the app; `ubuntu-latest` for the interface |
| Actions | `actions/checkout@v6`, `actions/setup-node@v6`, `actions/upload-artifact@v6`. GitHub's own only |
| Permissions | `contents: read`. No secrets, no deploy keys |
| Output | Check-run annotations for failures and numbers; `selftest-results` artifact (results, snapshots, the disk image) for 14 days |

## On the person's Mac, for a run of several agents (v0.3)

Not bundled; found on the person's own Mac and used as it is.

| Tool | Version | Used for |
|---|---|---|
| git | 2.38 or later to bring work in (`git merge-tree --write-tree` works out whether changes fit without touching a folder). Working copies themselves need `git worktree`, far older | Everything `GitWork` does (D-048). With an older git the panel says that it cannot tell whether changes fit, and brings nothing in |
| Git LFS | whatever the person installed, if any | Left as the person set it up, told to download nothing; switched off where a repository tells it to run programs (D-033, amended) |

## Agents on the development Mac

Used to check what Okkutsu sees, never bundled or modified: Claude Code 2.1.346, Codex 0.177.1,
Grok Build 2.0.21. OpenCode is not installed there. PROVIDERS.md says what each one offers.

## Not used, on purpose

No bundler, no TypeScript step (D-019), no Electron or other bundled browser, no animation
library (D-046), no analytics or crash-report service, no third-party GitHub actions, no
install scripts fetched at build time.
