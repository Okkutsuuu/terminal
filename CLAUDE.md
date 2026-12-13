# CLAUDE.md

@AGENTS.md

## Claude Code specifics

- AGENTS.md above is the shared source of truth for every agent. Put project rules there, not here.
- When testing agents inside a spike or the app from a Claude Code session, the spike strips
  `CLAUDECODE`, `CLAUDE_CODE_ENTRYPOINT` and `CLAUDE_CODE_SSE_PORT` from session environments so a
  nested `claude` starts normally. Launch the app with `open`, not as a child of the agent's shell,
  so it gets a clean launchd environment.
- Xcode is installed but not selected on the development Mac. Use
  `DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer` for a single command instead of
  changing the selection with `xcode-select`. SwiftPM builds work with Command Line Tools alone.
