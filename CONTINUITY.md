# Okkutsu Continuity

What Okkutsu remembers about a project, and how a project is handed from one agent to another.
Written for v0.2. Decisions: D-032 to D-036. Security rules: SECURITY.md, "Project context and
handoffs".

## In one paragraph

Each agent keeps its own history, in its own format, on its own terms. Okkutsu does not read
those histories and does not try to move a conversation from one provider to another. It keeps
a small record of its own for each project, on this Mac only, and when the person moves to
another agent it puts together a short text from that record and from what git says right now.
The person reads the text, changes it, and approves it. Only then is the new agent started and
given the text as its first message. The new agent is told to look at the repository itself
before it changes anything.

A handoff is a summary, not the earlier conversation. The sheet and the text itself both say so.

## What is kept

One project is one folder: the top folder of the git repository, or the folder that was opened
when it is not a repository.

| Kept | Where it comes from | Checked by Okkutsu? |
|---|---|---|
| Notes in six parts: what the project is for, what was asked for, decisions, instructions for agents, known problems, tests and what was verified | The person types them in the panel | They are the person's own words |
| Tasks | The person adds them; the plan of an agent in a Unified conversation, as it last stood | An agent's plan is what the agent said |
| Agent sessions: which agent, which mode, model and reasoning level, the folder, when, and the agent's own id for the session | Okkutsu, when it starts the session | Yes |
| For a Unified conversation: the person's last 5 messages, the agent's last reply, the files it reported changing | The conversation | What the agent said is not checked |
| Handoffs: when, from, to, provider, billing, the exact text that was sent, the outcome, what the folder check found | Okkutsu, at the handoff | Yes |

What is **not** kept:

- **What git says.** Branch, commit, worktree and changed files are read fresh every time they
  are shown or handed over. A stored copy would be stale the moment a file is saved.
- **Terminal contents.** What is typed into an agent's own terminal interface, and what it
  prints, is not read (the v0.1 rule). So for a Native Mode session Okkutsu knows that it ran,
  with what choice, and its session id, and nothing of what was said in it.
- **Secrets.** Anything shaped like a key, token, password or address is taken out before a
  message or reply is stored (see "Taking secrets out").
- **The agents' own histories.** They stay where each agent keeps them.

## Where it is kept

`~/Library/Application Support/Okkutsu/continuity/`, one JSON file per project. The folder can
be read by the person's account only (mode 0700), each file too (0600). A file's name is made
from a hash of the project's path, so a listing of the folder does not name the person's
projects. A project with nothing in it has no file.

No database, no index, no embeddings, no service: a project's record is a few kilobytes, read
and written whole (D-032). Limits keep it small: 16 KB a note, 200 tasks, 50 sessions, 30
handoffs, 48,000 characters a handoff.

## What the person can do with it

Shell menu, "Project Context…" (⇧⌘K), or the command palette:

- **Read** everything that is kept, with what git says now at the top.
- **Edit** the notes and the tasks. Notes are saved as they are typed.
- **Return** to an earlier session: its open tab, or the agent's own resume where it has one.
- **Read each handoff** exactly as it was sent.
- **Export** it all as one Markdown document.
- **Clear** the project: notes, tasks, session list and handoffs are removed. Sessions that
  are open at that moment are not written down again; the next session that starts is.
- **Switch it off** for one project (the switch at the top of the panel) or for all projects
  (Settings, Privacy). Off means nothing more is written down and nothing kept is offered in a
  handoff. What was kept before stays until it is cleared, and the panel says so.
- **Forget everything**: Settings, Privacy, "Project context of every project".

## Reading git

Okkutsu runs the person's own `git`, found on their login `PATH`, to read three things: the top
folder (`rev-parse --show-toplevel`), the state (`status --porcelain=v2 --branch -z`), and
whether the folder is a linked worktree (`rev-parse --git-dir --git-common-dir`). Nothing else.

Every call is made so that it only reads (D-033):

- `GIT_OPTIONAL_LOCKS=0`: no lock is taken and the index is not rewritten, so a read can never
  get in the way of an agent that is committing.
- `-c core.fsmonitor=false -c core.hooksPath=/dev/null`: a repository can name programs for git
  to run. They are not run.
- `--ignore-submodules=dirty`, and untracked folders are named but not walked into.
- `GIT_TERMINAL_PROMPT=0`, a small fixed environment, a time limit (8 seconds) and a size limit.
- On a Mac without developer tools, `/usr/bin/git` is a stand-in that opens an install window.
  It is not run unless the tools are there.

A folder that is not a repository, or a git that gives no answer, is said plainly ("This folder
is not a git repository, or git gave no answer") and everything else still works.

To notice changes, Okkutsu compares fingerprints: the commit, the branch, and for every changed
file its status, size and time of last writing. It never copies, stashes or moves a file, so
uncommitted and untracked work is preserved by not being touched.

## A handoff

The text has a fixed opening, parts, and a fixed closing.

| Part | Kind shown to the person | Holds |
|---|---|---|
| The repository now | Read by Okkutsu just now | Branch, last commit, upstream, worktree, the folder the agent starts in, the changed files as `git status` prints them (40 at most, then a count) |
| Instructions in the repository | Read by Okkutsu just now | Which of `AGENTS.md`, `CLAUDE.md`, `GEMINI.md` are in the top folder. Their names only: the agent reads them itself |
| The six kinds of notes | Your notes | Each note that is not empty |
| Tasks | Your notes, or said by an agent | Up to 60 tasks, an agent's marked as from its plan |
| The earlier session | Said by an agent. Nobody checked it | Which agent and model, the person's last 3 messages to it, the files it said it changed, its last reply |
| What to do next | Your notes | "Continue the task described above" when something was asked; otherwise "tell me what you found, then wait" |

The opening says who put the note together, that the person approved it, and that it is a
summary that can be out of date. The closing tells the agent to check the branch, read the
changes and open the files before changing anything, to trust what it finds over the note, and
not to reset, stash or discard uncommitted changes unless asked.

### Consent

Nothing is sent, and no agent is started, until the person presses "Hand over to …" on the
sheet. The sheet shows, before anything else: which provider the text goes to and through which
agent, how that agent is billed as far as Okkutsu can tell, and where it comes from. Every part
has a switch and can be edited. What is sent is exactly the text on the sheet, and it is kept in
the project's record afterwards.

"Start without a handoff" starts the agent with nothing.

### Taking secrets out

Before a draft is shown, everything in it goes through a filter that removes what is shaped
like a secret: private key blocks, the key formats of the large providers and code hosts, JWTs,
`Bearer` values, credentials inside URLs, values after names such as `password`, `token`,
`api_key`, and e-mail addresses. Each shows as `[removed]`, and the sheet says how many there
were. The person's home folder is written as `~`.

When the person presses the button, the final text is looked at once more. If it still holds
something of that shape (because the person typed it), the sheet says so and the button becomes
"Hand over anyway": the choice is the person's.

The filter is a safety net. It cannot know every secret, which is why the person reads the text.

## The switch, step by step

| # | Step | How |
|---|---|---|
| 1 | The state of the agent being left | Unified: the conversation's own phase. Native: what the agent reports about itself (OSC 7501). A program that does not report is "unknown", and the sheet says Okkutsu cannot see it |
| 2 | Is something still writing files? | A working agent blocks the handoff. The folder's fingerprint is taken when the sheet opens and again when the button is pressed; a difference is shown by file name and needs a second press |
| 3 | Pending permissions | An agent waiting for an answer blocks the handoff. Okkutsu never answers for the person |
| 4 | Project and folder | The new agent starts in the same folder. Nothing about the workspace changes yet |
| 5 | Git state | Read and shown in the text; the fingerprint is kept for step 13 |
| 6 | Uncommitted and untracked files | Never touched. Compared before and after |
| 7 | The earlier agent's session id | Recorded when the session started, or when the agent named it |
| 8 | The handoff | Built from the record and git, secrets taken out |
| 9 | Destination and billing | On the sheet's first lines |
| 10 | Consent | The button, after reading. A warning needs a second press |
| 11 | Start the new agent | Out of sight: it has no tab yet |
| 12 | Deliver | Unified: the first message of the conversation. Native: the agent's own "first message" argument. An agent whose command has no place for one is not offered a handoff in Native Mode, and the Switch says why |
| 13 | Verify | Unified: the agent answered the protocol's opening and took the message. Native: the agent's program is in front in its terminal, or reports, and is still there a second and a half later. The folder is compared with step 5 |
| 14 | Change the workspace | Only now does the new agent get its tab and the focus. The earlier agent's tab stays open |

### When it fails

| What happened | What the person sees | What is left |
|---|---|---|
| The agent could not start, or stopped at once | "The switch did not go through", with the agent's own words | The workspace as it was. What was started is ended, and only that |
| A Native agent stopped right after starting | The same, and "Show its terminal" | Its terminal, if the person asks to see it; otherwise ended |
| The agent's sign-in has run out | "… needs you to sign in again", and "Sign in with …" where the agent has a sign-in command | Nothing was sent. The sign-in opens the agent's own sign-in in a terminal; Okkutsu types nothing |
| The agent did not take the message | "… did not take the handoff" | The same |
| The sheet is closed in the middle | | What was started is ended |

"Try again" reads the project again and keeps what the person wrote. Every attempt, delivered
or not, is in the project's handoff list with its outcome.

Nothing in a switch runs `git reset`, `stash`, `checkout` or `clean`, ends another process, or
answers a prompt. The earlier agent is not stopped: its session stays open, and after it is
closed it can be returned to through the agent's own resume (`claude --resume <id>`,
`codex resume <id>`, `session/load` in Unified Mode).

## Two agents in one folder

v0.2 does not isolate agents from each other; v0.3 does, with git worktrees. Until then:

- A handoff only leaves from an agent that is at rest.
- The Switch says so when another agent is at work in the folder.
- In a Unified conversation, a message sent while another agent is working in the same folder
  is held once, with the reason, and sent on the second return.
- When two agents are working in one folder at the same time, the window's status line for
  screen readers says so, and both tabs show their agents at work.

These are warnings, and the person decides. Nothing is blocked that the person insists on.

## Honest limits

- A Native Mode session's content is unknown to Okkutsu, so a handoff from Claude Code or Codex
  carries git, the person's notes and the session's id, not what was said. The person can write
  what matters into the "What to do next" part or the notes.
- "Said by an agent" parts are exactly that. They are marked, and the new agent is told to
  check for itself.
- In Native Mode the text is passed as a command-line argument, so for as long as the agent
  runs, other programs of the same user can read it in the process list. It never holds what
  the filter removed.
- The fingerprint notices added, removed and rewritten files that git shows as changed. A file
  git ignores can change without being noticed.
- A handoff longer than 48,000 characters is refused, with the count.

## For developers

| Piece | Where |
|---|---|
| The record, its limits, the export | `app/Sources/OkkutsuCore/Continuity.swift` |
| Reading git | `app/Sources/OkkutsuCore/GitState.swift` |
| The filter and the draft | `app/Sources/OkkutsuCore/Handoff.swift` |
| Host side: recording, bridge messages | `app/Sources/Okkutsu/ContinuityHost.swift` |
| Panel and sheet | `app/web/js/continuity.js`, wording and rules in `continuitymodel.js` |
| The switch itself | `handover` and `runHandover` in `app/web/js/main.js` |

Bridge messages: `continuity.get`, `continuity.save`, `continuity.clear`, `continuity.clearAll`,
`continuity.export`, `handoff.state`, `handoff.prepare` (builds a draft, sends nothing),
`handoff.compose` (the final text, the second look at the folder and at secrets),
`handoff.done` (the last look at the folder, and the record).

Tests: `ContinuityTests.swift` (the store, a real repository with a hostile setting, the filter,
the draft), `web/test/continuity.test.mjs`, the browser harness (37 checks), and the self-test's
`continuity` step, which makes a repository, runs a conversation in it, hands it over, makes the
next start fail, then makes its sign-in run out (TESTING.md).
