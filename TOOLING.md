# Tooling

What the build, the tests and CI use, and at which versions. Last updated 13 December 2026.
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
| `geist` | 1.10.0 | OFL-1.1 | Interface typeface (approved in DESIGN.md) |
| `@fontsource/jetbrains-mono` | 5.3.1 | OFL-1.1 | Terminal typeface |

The build copies the licence files of xterm.js and of both typefaces into the app.

## For testing only

| Tool | Version | Used for |
|---|---|---|
| XCTest | with Swift | `swift test` (53 cases) |
| Node's test runner | with Node | `npm test` (33 cases) |
| Playwright with Chromium | 1.66.0 in CI | `npm run check`: the interface with a stand-in host (TESTING.md, A-5). Installed on demand, never a dependency of the app |
| `ffmpeg` | any | Only to remake `app/test-media/clip.mp4`; not needed to build or test |

## CI

`.github/workflows/ci.yml` on GitHub Actions (DECISIONS.md D-025).

| | |
|---|---|
| Runners | `macos-26` (Apple silicon) for the app; `ubuntu-latest` for the interface |
| Actions | `actions/checkout@v6`, `actions/setup-node@v6`, `actions/upload-artifact@v6`. GitHub's own only |
| Permissions | `contents: read`. No secrets, no deploy keys |
| Output | Check-run annotations for failures and numbers; `selftest-results` artifact (results, snapshots, the disk image) for 14 days |

## Agents on the development Mac

Used to check what Okkutsu sees, never bundled or modified: Claude Code 2.1.346, Codex 0.177.1,
Grok Build 2.0.21. OpenCode is not installed there. PROVIDERS.md says what each one offers.

## Not used, on purpose

No bundler, no TypeScript step (D-019), no Electron or other bundled browser, no analytics or
crash-report service, no third-party GitHub actions, no install scripts fetched at build time.
