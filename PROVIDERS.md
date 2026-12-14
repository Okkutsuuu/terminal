# Providers and agents

Last updated 14 December 2026. This is the source of truth for how Okkutsu talks to each coding
agent, what each one really supports, and what each vendor's terms allow. Okkutsu Switch, Unified
Mode, Continuity and Vision are built from this file. What the app itself offers is declared in
`app/config/agents.json` (the catalog); if a fact here changes, change the catalog with it. The
decision behind the table below is D-027 in DECISIONS.md.

Evidence tags used below:

- **[ran]** observed by running the vendor's current CLI in a sandbox with no login, no API key and
  no prompt (13 Dec 2026, Linux x64; the same binaries ship for macOS).
- **[mac]** observed on the development Mac (macOS 27.2) on 13 and 14 Dec 2026, with the versions
  in the summary table, signed in with the owner's own subscriptions. No API key was used.
- **[doc]** read in the vendor's official documentation on 13 Dec 2026 (URL given).
- **[unverified]** not confirmed yet; never shown to the person as a working capability.

Raw evidence (help output, protocol schemas, live captures, full research reports) is kept outside
the repository in the project's shared `research/` folder, because it is large and vendor-owned.

## The two modes

| | Native Mode | Unified Mode |
|---|---|---|
| What runs | The agent's own TUI, unmodified, in a real PTY | The agent's documented machine protocol, drawn by Okkutsu |
| Sign-in | The agent's own login, typed by the person in the terminal | Whatever the protocol's own auth offers; Okkutsu never sees a token |
| Permissions | The agent's own prompts | The protocol's permission request, answered by the person in Okkutsu |
| Available for | Every agent that runs in a terminal | Only agents with a documented protocol **and** terms that allow a third-party app to drive it |

Native Mode is always the fallback. Unified Mode is offered per agent only when both conditions in
the last row hold. Okkutsu never scrapes terminal text to fake structured events.

## Summary

What 0.3.0 offers (the same as v0.2: v0.3 changed nothing about how an agent is run):

| Agent | Installed on the dev Mac | Native Mode | Unified Mode in v0.2 | Why |
|---|---|---|---|---|
| Claude Code (`claude`) | 2.1.346 [mac] | Yes | **No** | A claude.ai subscription may only be used in Claude Code itself (terms, below). With an API key the terms would allow it; that path is not built or checked |
| Codex (`codex`) | 0.177.1 [mac] | Yes | **No** | OpenAI's terms for app-server sign-in (below) |
| Grok Build (`grok`) | 2.0.21 [mac] | Yes | **Yes** | xAI documents ACP for custom apps; checked on the Mac |
| OpenCode (`opencode`) | not installed [mac] | Yes | **No, until checked on a Mac** | It speaks ACP natively (OpenCode 2); nothing about it has been verified on macOS yet |
| Gemini CLI (`gemini`) | not installed [mac] | Runs like any program | Not in the catalog | Low priority: Google moved consumer sign-in to Antigravity CLI in June 2026 |

OpenRouter and local models (Ollama, LM Studio) are reached through OpenCode's own provider
configuration, not by Okkutsu.

## Agent Client Protocol (ACP)

The one protocol Okkutsu implements for Unified Mode. JSON-RPC 2.0, newline-delimited JSON over the
agent's stdin/stdout, no network port. Okkutsu implements **wire `protocolVersion: 1`** against
`@agentclientprotocol/sdk` 2.15.0's `schema/v1/schema.json` (Apache-2.0). Protocol v2 is a preview
and is not used. The client is `app/Sources/OkkutsuCore/ACPConnection.swift` (the wire) and
`UnifiedSession.swift` (one conversation); ARCHITECTURE.md says how they fit. Okkutsu advertises no
client capabilities (`clientCapabilities: {}`): the agent reads and writes files and runs commands
with its own tools, and asks permission through the protocol.

Launch commands [ran, except where marked]:

| Agent | Command | Sign-in for ACP |
|---|---|---|
| Grok Build 1.x | `grok agent stdio` | `grok login` first (in a terminal), then `authenticate` |
| Grok Build 2.x | `grok agent stdio` [mac, 2.0.21]. There is **no** `acp` subcommand in 2.0.21: `grok acp` would send the word "acp" as a prompt | `grok login` first; then `session/new` works with no `authenticate` call [mac] |
| OpenCode 2 | `opencode acp` | terminal auth: `opencode acp --login` |
| Gemini CLI | `gemini --acp` | `authenticate` with `oauth-personal`, `gemini-api-key` or `vertex-ai` |
| Claude Code | `npx @agentclientprotocol/claude-agent-acp` (Zed's adapter over the Agent SDK; not Anthropic's) | terminal auth: `claude auth login` |
| Codex | `npx @agentclientprotocol/codex-acp` (Zed's adapter over `codex app-server`; not OpenAI's) | `authenticate` with `chat-gpt` or `api-key` |

What each advertised in a real `initialize` reply [ran]:

| | Images in prompts | Load a past session | List / resume / close | Model and effort as config options |
|---|---|---|---|---|
| Grok Build 1.0.112 | yes | yes | yes / yes / yes | yes (`model`, `reasoning_effort`) [doc] |
| OpenCode 2.5.1 | yes | yes | yes / yes / yes | yes (`model`; `effort` appears for models with variants) |
| Gemini CLI 0.73.0 | yes | yes | no / no / yes | no (model by flag only; no thinking control) |
| Claude adapter 0.117.1 | yes | yes | yes / yes / yes | yes (`model`, `effort`, `fast`, `mode`) |
| Codex adapter 2.14.1 | yes | (not captured) | (not captured) | (needs sign-in to see) |

Model and reasoning level are **session config options** in ACP: an option with
`category: "model"` is the model picker, `category: "thought_level"` is the reasoning level, and
`session/set_config_option` changes them mid-session. `session/set_model` was removed from the
protocol in June 2026 and is not used.

`session/new` succeeds without credentials on OpenCode and on the Claude adapter, so it cannot be
used to tell whether the person is signed in. It is also not harmless: on Grok Build 2.0.21 it
runs the person's own session-start hooks and starts their MCP servers [mac]. **Okkutsu never
opens a session as a background check.** What the Switch shows about an agent comes only from the
commands in the next section.

## What Okkutsu asks an agent about itself

`AgentProbe` runs these, once per agent found, in the person's login shell, each with a
ten-second limit. Only the answers below are kept: no token, no email address, no organization.
Environment variables are looked at by name only.

| Agent | Version and identity | Signed in, and who pays | Models |
|---|---|---|---|
| Claude Code | `claude --version` (must contain "Claude Code") | `claude auth status --json`: `loggedIn`, `authMethod`, `apiProvider`, `subscriptionType` [mac] | The catalog's short names (`fable`, `opus`, `sonnet`, `haiku`); it has no command that lists models |
| Codex | `codex --version` | `codex login status`: "Not logged in" [ran]; "Logged in using ChatGPT" when signed in with a ChatGPT plan [mac, 0.177.1]; an answer it does not recognise shows as "billing not known" | `codex debug models --bundled`: the catalog built into that copy, with each model's reasoning levels [mac] |
| Grok Build | `grok --version`; `grok --help` must contain "Grok Build" | `grok models` prints "You are not authenticated." when signed out [mac] | `grok models`: "Available models", the default marked [mac] |
| OpenCode | `opencode --version` | Not asked | Not asked |

## Claude Code

- **Binary** `claude`, 2.1.346. Installed by Anthropic's installer, Homebrew or npm. Okkutsu
  detects the person's own install and never bundles it.
- **Sign-in** is Claude Code's own: `claude auth login` or `/login`, in a terminal. Okkutsu never
  reads the Keychain item or `~/.claude/.credentials.json`.
- **Signed-in state without reading tokens** `claude auth status --json` → `loggedIn`,
  `authMethod` (`none`, `claude.ai`, `oauth_token`, `api_key`, `api_key_helper`, `third_party`),
  `apiProvider`. Exit code 0 when signed in, 1 when not. [ran]
- **Billing trap** `ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN`, `CLAUDE_CODE_OAUTH_TOKEN` and
  `CLAUDE_CODE_USE_BEDROCK|VERTEX|FOUNDRY` in the environment override a subscription sign-in
  without asking [ran]. Okkutsu shows the billing source from `auth status` and labels it; it
  never sets or removes these on its own.
- **Terms** (https://code.claude.com/docs/en/legal-and-compliance and
  https://code.claude.com/docs/en/agent-sdk/overview, read 13 Dec 2026):
  - "Unless previously approved, Anthropic does not allow third party developers to offer
    claude.ai login or rate limits for their products, including agents built on the Claude Agent
    SDK."
  - "Developers building products or services that interact with Claude's capabilities, including
    those using the Agent SDK, should use API key authentication… developers may not collect,
    store, or intermediate Claude.ai credentials or session tokens — sign-in to a Claude account
    must complete through Anthropic's own flow."
  - Nothing prevents "an end user from signing in to the unmodified Claude Code binary with their
    own Claude subscription".
  - Anthropic's headless page describes `claude -p` as the Agent SDK.
  - **Decision for Okkutsu (D-027):** Native Mode is the Claude Code experience. Unified Mode for
    Claude Code is not offered in v0.2 in any sign-in state, and the Switch says why. For
    subscription sign-ins this changes only if Anthropic approves it in writing. For API keys
    the terms above would allow it; it would still need building and checking, and it would spend
    API credit, which needs the owner's say.
  - The product is never named after Claude Code, and the binary is never modified.
- **Models and effort** `--model <alias|id>` and `--effort low|medium|high|xhigh|max` at launch
  [ran] [mac]. Aliases today: `default`, `opus`, `fable`, `sonnet`, `haiku` [ran, offline list].
  In the TUI the person changes them with `/model` and `/effort`; Okkutsu does not type commands
  into an agent, so in Native Mode a model change means starting a new session with new flags
  (the previous one stays resumable). Okkutsu never sets `CLAUDE_CODE_EFFORT_LEVEL`.
- **Sessions** `--session-id <uuid>`, `-r/--resume <id>`, `-c/--continue`, `--fork-session`
  [ran] [mac]. Okkutsu gives each new Claude Code session an id of its own, so that exact session
  can be returned to. A first message is the last argument.
- **Its question about trusting a folder** comes first in a folder it has not seen, before any
  first message is read. In 2.1.346 its two answers have no numbers and its pointer starts on
  "No, exit" [mac, 14 Dec 2026]; earlier versions numbered them with "Yes" first. Okkutsu
  never answers it (the tab says "needs you: asks to trust this folder"). Only the acceptance
  runs do, in their own throwaway folders, and they read the layout instead of assuming one
  (D-044). In a git worktree the plain answer reads "Yes, I trust this folder and its
  repository" [mac, the run of 14 Dec 2026]: the question comes for a run's working copy
  too, once per copy.
- **What it does without asking is its own setting.** On the development Mac it runs in its
  "auto mode" (the owner's setting there): it asked nothing before its edits in any of the
  acceptance runs, and in one it said it had run `git status`, `git diff` and `cat` although
  its message asked for no command [mac, 14 Dec 2026]. Okkutsu passes no permission flag and
  changes no setting, so a brief's "run no command" is a request to the agent, not a control.
- **A brief as its first message, and its report** [mac, the run of 14 Dec 2026]: a brief of
  1,303 characters and a handoff of 1,742, each given as the last argument of its command
  line, were taken whole. Asked to, it wrote the report file under the name its brief gave,
  in the form asked (`STATUS: finished` and the five headings), and did not commit it.
- **Images, Native Mode** three documented ways [doc: Claude Code documentation, "Work with
  images", read 14 Dec 2026, and https://code.claude.com/docs/en/interactive-mode]: "Drag and
  drop an image into the Claude Code window", "Copy an image and paste it into the CLI with
  `Ctrl+V`", and "Provide an image path to Claude". An image it took shows as `[Image #1]`.
  PNG, JPEG, GIF, WebP. Okkutsu uses the third: a pasted or chosen picture becomes a private
  PNG or JPEG file and its path is pasted as text; a file dropped on the terminal is typed as
  its own path, as Terminal does (D-039). Claude Code's own Control-V
  still works inside Okkutsu's terminal, because Okkutsu passes the key through and Claude Code
  reads the clipboard itself. Whether a pasted path becomes an `[Image #N]` chip inside Okkutsu
  is [unverified] until tested on the Mac.
- **Status** OSC 7501 (verified in Phase 0), OSC 9;4 progress, OSC 133, title.
- **Usage** In Native Mode only what Claude Code draws itself (`/usage`). Shown as unavailable in
  Okkutsu.

## Codex

- **Binary** `codex`, 0.177.x. Sign-in is Codex's own: `codex login` (browser) in a terminal.
  `codex login status` reports the state without printing tokens; signed in with a ChatGPT
  plan it says "Logged in using ChatGPT" [mac, 0.177.1, 14 Dec 2026].
- **Terms** (https://learn.chatgpt.com/docs/app-server.md, read 13 Dec 2026): "Codex app-server
  is the interface Codex uses to power rich clients", and under Auth endpoints: "App-server
  authentication has never been permitted for commercial or hosted services"; local or
  open-source apps "can continue using it". OpenAI's partner route (Sign in with ChatGPT) has the
  app handle tokens itself, which Okkutsu will not do.
  - **Decision for Okkutsu (D-027):** Native Mode is the Codex experience. Unified Mode for Codex
    is not offered in v0.2. It can be revisited if Okkutsu's licensing and OpenAI's terms line up
    (that is the owner's call: licensing is a distribution decision).
- **Models and effort** `-m <id>`; `-c model_reasoning_effort=<level>` (still works, marked
  deprecated) or a profile (`-p <name>`) [ran] [mac]. Each model's levels come from
  `codex debug models --bundled` [mac].
- **Sessions** `codex resume --last`, `codex resume <id>`, `codex fork` [mac]. Codex takes no id
  for a new session, so Okkutsu can return to "the last session in this folder", not to one by id.
- **Images, Native Mode** `-i/--image <path>` attaches to the first prompt [ran]; the
  documentation also says to "paste an image into the interactive composer" [doc
  https://learn.chatgpt.com/docs/codex/cli, read 14 Dec 2026]. In the TUI, Ctrl+V reads the
  clipboard [ran: binary text]. Okkutsu pastes the path of a private file (D-039) and does not
  use `--image`, which exists only for a first prompt. What Codex does with a pasted image path
  is [unverified]: its documentation does not say, so the capability note promises only that
  the path is put in the terminal.
- **Status** OSC 7501 (verified in Phase 0), OSC 9 notifications.
- **Notes** `--full-auto` no longer exists; Okkutsu never passes approval-bypass flags.
  Codex's own interface starts `codex app-server` processes that stay behind when its terminal
  closes [mac: two were left after one start and close]. They are Codex's own machinery.
  Okkutsu ends only the session it started and leaves them alone.

## Grok Build

- **What it is** xAI's official coding agent. Binary `grok`, npm `@xai-official/grok`
  (maintained by xAI), source `github.com/xai-org/grok-build`. Two lines share the binary name:
  1.x ("native") and 2.x ("unified", merged with Cursor's agent CLI). `grok --version` tells them
  apart. The dev Mac has 2.0.21. A community `@vibe-kit/grok-cli` also installs a `grok` binary
  and is **not** xAI's: Okkutsu checks that `grok --help` starts with "Grok Build" before treating
  the binary as Grok Build.
- **Sign-in** `grok login` (browser, at auth.x.ai) or `grok login --device-auth`, in a terminal.
  Tokens live in `~/.grok/auth.json`; Okkutsu never reads it. Started with an empty home
  folder, 2.0.21 has no sign-in at all: `initialize` lists one sign-in method (id `grok.com`,
  shown as "Cursor") and no saved one, and `session/new` answers -32000 "Authentication
  required" [mac, 14 Dec 2026]. The acceptance run uses that to see a signed-out Grok Build
  without touching the owner's sign-in (D-044).
- **What it prints about the account** `grok models` names the signed-in account in its first
  line [mac]. Okkutsu reads only the lines that list a model and keeps nothing else of that
  output; results and reports must not quote that line.
- **Billing trap** with no session token, `XAI_API_KEY` in the environment is used silently
  (API billing) [doc: bundled user guide, 02-authentication]. Third-party models chosen inside
  Grok Build are billed from prepaid credit [doc https://docs.grok.com/x-subscription/overview].
  Okkutsu labels the billing source and never passes `--api-key`.
- **Terms** the CLI is Apache-2.0 and its guide says of ACP: "Use it from IDEs, SDKs, eval
  harnesses, and custom apps" [doc: bundled user guide, 15]. No restriction on embedding found.
- **ACP, 1.0.112** `initialize` with no credentials [ran]: `loadSession`, images, embedded
  context, session list/resume/close, auth method `grok.com`, and a model list in
  `_meta.modelState` with per-model reasoning efforts. `session/new` without sign-in fails with
  -32000.
- **ACP, 2.0.21** `grok agent stdio` [mac]: `initialize` answers `protocolVersion` 1, image
  prompts supported, `loadSession` true. Signed in, `session/new` works without `authenticate`.
  Config options are a flat list: `model`, `reasoning_effort`, `fast`; changed with
  `session/set_config_option`. Vendor notifications named `_x.ai/...` arrive around replies and
  are ignored, as the protocol says unknown `_` methods must be. Agent sessions start in ask mode
  (permission prompts on). Okkutsu never passes `--always-approve`.
- **Reopening a conversation, 2.0.21** [mac, acceptance run of 14 Dec 2026]: `session/load` of a
  conversation whose last process is still ending is refused with "Invalid request" (its own log:
  the resume failed at "attach", `held_by_other_process`). Two seconds after Okkutsu closed the
  conversation that was still so. Okkutsu asks again, a second apart, for up to ten seconds
  after it closed a conversation itself, and only then starts a new one and says so. A
  conversation Okkutsu did not just close is not waited for. Shown to work with the real
  program in the fourth acceptance run [mac, commit `b898598`, 14 Dec 2026]: Okkutsu returned to
  the closed conversation, Grok Build loaded it from its own record, and asked what it had
  added, it answered `multiply`. Whether that return needed a second asking was not recorded.
- **Its requests, 2.0.21** [mac, the runs of 14 Dec 2026]: before each edit and before
  writing a new file it sends `session/request_permission` naming the file by its whole
  path ("Edit" or "Write", then the path), with the answers "Yes" (allow once), one that
  allows edits in the folder for the session, and a refusal. It asked once per file. A brief
  of 2,760 characters as the first turn of a conversation was taken whole; asked to, it wrote
  its report file under the name its brief gave, with `STATUS` and `VERDICT` where Okkutsu
  reads them. It reported no usage for the task.
- **Native Mode flags, 2.0.21** `-m/--model`, `--reasoning-effort`, `-r/--resume <id>`,
  `-c/--continue`, `-s/--session-id <id>` [mac]. A first message is the last argument.
- **Images, Native Mode** Ctrl+V pastes a clipboard image; a dragged or pasted image file becomes
  an `[Image #N]` chip [doc: bundled user guide, 03]. An `--image` flag exists for prompts given
  on the command line (since 1.0.94) [doc: Grok Build changelog, read 14 Dec 2026]; Okkutsu does
  not use it. A pasted path inside Okkutsu: [unverified].
- **Images, Unified Mode** image blocks in the prompt, the protocol's own way, when `initialize`
  says `promptCapabilities.image` (true on 2.0.21 [mac]). Okkutsu sends PNG or JPEG only (D-038).
  A full turn with a real picture inside the app [mac, the acceptance runs of 14 Dec 2026]:
  the picture is taken and the turn answered from it. Off a picture of the whole window
  with one pixel to a point (letters 11 pixels tall) it read seven of eight characters of a
  code right; off one with every pixel the display has (2880 by 1800, capitals 21 pixels
  tall) it again read seven of eight, a `W` taken for an `M` [mac, the fourth run]. Small text
  in a picture is read as well as the model reads it.
- **Status** OSC 7501 only if the terminal answers the support query (Okkutsu does), else
  OSC 9 / 99 / 777 or BEL by terminal.

## OpenCode

- **Two versions.** `opencode-ai` on npm is OpenCode 1 (legacy). OpenCode 2 is `@opencode/cli`;
  `opencode --version` prints `opencode v2.x.y` for 2 and a bare number for 1 [ran].
  **Okkutsu supports OpenCode 2 only.** OpenCode 1 opens an unauthenticated local HTTP server with
  shell endpoints [ran], which is not acceptable next to a web view that shows remote sites; with
  version 1 Okkutsu offers Native Mode only and says why.
- **Sign-in** OpenCode's own (`opencode auth login`). `opencode auth list --format json` lists
  connections without secrets [ran]; Okkutsu never calls the endpoints that return secrets.
- **Billing labels** provider API keys and OpenRouter: API-billed. Ollama and LM Studio on
  loopback: local inference. Environment keys (`OPENAI_API_KEY`, …) silently become API-billed
  connections [ran]: labelled, never hidden.
- **ACP** `opencode acp` with `OPENCODE_DISABLE_AUTOUPDATE=1`, never `--auto`. Model, mode and
  (where the model has variants) effort are config options [ran]. OpenCode 2 still opens a
  password-protected loopback port in ACP mode [ran]; Okkutsu does not use it.
- **Images** ACP image blocks; PNG, JPEG, GIF, WebP up to 20 MiB [doc/ran: types]. TUI: Ctrl+V.
- **Status** OSC 7501 from the v2 TUI (`app=opencode`) [ran].

## Capability declarations

`app/config/agents.json` declares fifteen capabilities for each agent in each mode it has (yes,
partly or no, with a sentence), and the Switch shows exactly that ("What works in … Mode"). A test
fails if an entry leaves one out. "No" means the control is absent or marked unavailable with the
reason; nothing is simulated. In general terms:

| Capability | Native Mode (any agent) | Unified Mode (ACP) |
|---|---|---|
| Sign-in | The agent's own, in the terminal | Agent-defined: terminal auth or `authenticate` |
| Signed-in state | Where the CLI has a token-free status command (Claude, Codex) | `auth/status` where advertised; else unknown |
| Model list | Bundled, versioned catalog of launch flags; marked "from catalog" | Live, from the session's config options |
| Reasoning levels | Launch flag where the CLI has one | Live, from config options |
| Change model mid-session | No: a new session is started (the old one stays resumable) | Yes where the option exists |
| Create / resume session | Yes / the agent's own resume command | Yes / `session/load` or `session/resume` where advertised |
| Permissions | The agent's own prompts; Okkutsu never answers | `session/request_permission`, answered by the person |
| Images | A pasted or chosen picture is saved to a private file and its path is pasted as text for the person to send; a dropped file is typed as its own path. What the agent makes of the path is the agent's own (documented for Claude Code and Grok Build) | Image content blocks where `promptCapabilities.image`; else a private file and its path in the message, with a note |
| Streaming, tool activity, plan | The TUI draws it | Yes |
| Usage and limits | Not available | Only what the agent reports (`usage_update`); else unavailable |
| Cancel | The agent's own key | `session/cancel` |

## Images (Okkutsu Vision)

How a picture reaches an agent is decided by who takes it, not by which agent it is (D-039):

- **Unified Mode, agent says it takes images:** ACP image blocks (`type: "image"`, `mimeType`,
  base64 `data`) in `session/prompt`. Okkutsu says "received" once the agent showed work on
  the turn or answered it.
- **Unified Mode, agent takes no images:** a private file, its plain path in the message, and a
  note that names the agent. The agent reads the file with its own tools if it can.
- **Native Mode, and any other program in a terminal:** a private file, its path pasted as
  text. Okkutsu says where the picture was saved, never that the agent has it. One exception:
  a file dropped on the terminal (or copied in the Finder and pasted) is typed as its own
  path, as Terminal does, and the agent reads the original.

Apart from that exception every picture is redrawn before it goes anywhere (D-038): the host
writes a PNG, or a JPEG when the PNG would be over 3.75 MB, longest side at most 3072 px.
Okkutsu opens PNG, JPEG, GIF, WebP, TIFF, BMP, HEIC and AVIF where the Mac's WebKit does; not
SVG, not PDF. These bounds are Okkutsu's own and sit
inside what the agents document (Claude Code: PNG, JPEG, GIF, WebP; OpenCode: up to 20 MiB).
No provider's per-model limits are hardcoded: a model that cannot read a picture says so
itself, and its answer is shown.

Not used, on purpose: an agent's own paste key typed by Okkutsu (it never sends keystrokes for
the person), start-up flags such as `--image` (first prompt only), inline-image escape
sequences (picture bytes in a terminal).

## Runs of several agents (Okkutsu Orchestration)

A run (ORCHESTRATION.md) changes nothing about how an agent is run: each task's agent is
started exactly as the Switch would start it, in the mode its provider allows, with the
person's own sign-in. What a run adds, per mode:

| | Native Mode (Claude Code, Codex, OpenCode; Grok Build if chosen so) | Unified Mode (Grok Build) |
|---|---|---|
| How the brief reaches the agent | As the first message, on the agent's own command line, the same way an approved handoff does (D-037) | As the first turn of the conversation |
| The agent's questions | Its own, in its terminal. Okkutsu never answers one | `session/request_permission`, answered by the person |
| How Okkutsu knows it has finished | The report file its brief asked for appears in its folder, or its session ends. The terminal is not read | The same file; a turn that ends without one is shown as stopped without a report |
| Usage in the Agents panel | Not available: the agent reports it to the person in its terminal, not to Okkutsu | What the agent reports (`usage_update`): tokens in context, the window, cost when given |
| A cost limit | Cannot bite, and the panel says so | Counts the reported cost only |
| Model and level | Set when the session starts, from the task | Set on the conversation, from the task |

Rules that follow from the providers' terms and are kept in the host:

- **No agent is put in another's place.** When an agent is not installed, not signed in, at
  its limit or refused, the task waits for the person. Okkutsu never moves it to another
  agent, another provider or another way of paying.
- **A change of provider is the person's.** Only the person gives a task to another agent,
  from those they allowed for runs; the task's row then names that agent's provider and how
  it bills, and its brief is shown before the project's text goes there.
- **Billing is said before a run starts**, per agent, from the same check the Switch uses. A
  brief for an agent billed by an API key, or by nobody knows what, is shown every time.
- **Nothing is wrapped.** Claude Code and Codex are not driven through an SDK, a headless
  mode or a stream of events for a run (D-027). They run in their own terminal interface,
  as a person would run them, one session per attempt.
- **No rate limit is routed around.** Agents at once is the person's number (1 to 4); a run
  does not spread work over accounts or agents to get past a limit.

Claude Code and Grok Build each wrote the report file as asked and took a brief of this
length whole, in one run on the development Mac (above, under each agent; RELEASE-READINESS.md,
"The run with real agents"). Codex has not been in a run.

## Still to verify on a signed-in Mac

Kept here so nobody mistakes them for facts.

1. Grok Build in Unified Mode inside the app. Done on the Mac, 14 Dec 2026: streaming, a
   permission request allowed once, an image, and (fourth acceptance run, commit `b898598`)
   loading a closed conversation again from Grok Build's own record. Still open: cancel by
   the person. No run has pressed Stop with the real program, so the Switch shows Grok
   Build's Unified cancel as "partly" (`app/config/agents.json`, since 0.3.0).
2. Done: the agent checks (`AgentProbe`) against the three installed agents, inside the app.
   Their commands were run by hand on the Mac on 14 Dec 2026 and answer as the checks expect
   (Claude Code: signed in, claude.ai plan; Codex: "Logged in using ChatGPT"; Grok Build: 56
   models, default `grok-4.7`; none of the billing variables set), and inside the app the
   acceptance runs found all three installed, signed in and billed to their plans.
3. Done: `codex login status` wording when signed in (above).
4. Native image attach by pasted path, per agent, inside Okkutsu: does Claude Code, Codex and
   Grok Build each show its own image mark for a pasted path, with and without spaces in it.
   Also: a real screenshot (`⌃⇧⌘4`) pasted with `⌘V`, a file dragged from Finder, and what
   "Copy Image" in Safari and Chrome puts on the clipboard.
5. Whether Claude Code and Codex emit OSC 7501 unchanged in their current versions.
6. OpenCode 2 end to end (needs it installed).
7. A run of several agents with the real programs. Done once on the Mac, 14 Dec 2026, with
   Claude Code and Grok Build: each wrote the report file its brief named, with `STATUS`
   (and `VERDICT` for the review) where Okkutsu reads them; a brief survived being a first
   message on a command line; Claude Code's folder-trust question appeared for the working
   copy. Still open: Codex in a run, an `@` in a path inside a brief, and usage (Grok Build
   reported none for its task).
