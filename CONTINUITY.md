# Okkutsu Continuity

What Okkutsu remembers about a project, and how a project is handed from one agent to another.
Written for v0.2. Decisions: D-032 to D-037. Security rules: SECURITY.md, "Project context and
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
  message, a reply or an agent's plan is stored (see "Taking secrets out"). The text is
  filtered first and shortened second, so a key is never cut in half before the filter sees it.
- **The agents' own histories.** They stay where each agent keeps them.

## Where it is kept

`~/Library/Application Support/Okkutsu/continuity/`, one JSON file per project. The folder can
be read by the person's account only (mode 0700), each file too (0600). A file's name is made
from a hash of the project's path, so a listing of the folder does not name the person's
projects. A project with nothing in it has no file.

No database, no index, no embeddings, no service: a project's record is a few kilobytes, read
and written whole (D-032). Limits keep it small: 16 KB a note, 200 tasks of 500 characters, 50
sessions, 30 handoffs, 48,000 characters a handoff. Every text and list has a limit, whoever
wrote it, and the limits are applied again whenever a file is read.

A file is written under another name first and then takes the old one's place whole, private
from the moment it exists, and never through a link. If writing fails (a full disk), the panel
says "NOT SAVED" and the change stays in memory.

A file from another version of Okkutsu is read as far as it is understood: a missing or
unknown field never throws the rest away. A file that cannot be read at all is not written
over and not deleted. It is moved aside (`<name>.unreadable`), the panel says so, and the
project starts with an empty record. Clearing the project removes that file too.

## What the person can do with it

Shell menu, "Project Context…" (⇧⌘K), or the command palette:

- **Read** everything that is kept, with what git says now at the top.
- **Edit** the notes and the tasks. Notes are saved as they are typed. If an agent's plan
  arrived while the person was editing the tasks, their older list is not written over the
  newer one: the panel shows the newer list and says so.
- **See what is kept from each session**: under a Unified conversation's entry, the person's
  last messages to it, its last reply and the files it said it changed.
- **Return** to an earlier session: its open tab, or the agent's own resume where it has one.
- **Read each handoff** exactly as it was sent.
- **Export** it all as one Markdown document.
- **Clear** the project: notes, tasks, session list and handoffs are removed. Sessions that
  are open at that moment are not written down again; the next session that starts is.
- **Switch it off** for one project (the switch at the top of the panel) or for all projects
  (Settings, Privacy). Off means nothing more is written down and nothing kept is offered in a
  handoff. What was kept before stays until it is cleared, and the panel says so.
- **Forget everything**: Settings, Privacy, "Project context of every project". A project that
  was switched off stays switched off: forgetting never starts the keeping again.

## Reading git

Okkutsu runs the person's own `git`, found on their login `PATH`, to read four things: the top
folder (`rev-parse --show-toplevel`), which filter programs are set (`config --get-regexp`),
the state (`status --porcelain=v2 --branch -z`), and whether the folder is a linked worktree
(`rev-parse --git-dir --git-common-dir`). Nothing else.

Every call is made so that it only reads, and runs nothing the repository chose (D-033):

- `GIT_OPTIONAL_LOCKS=0`: no lock is taken and the index is not rewritten, so a read can never
  get in the way of an agent that is committing.
- `-c core.fsmonitor=false -c core.hooksPath=/dev/null`: a repository can name programs for git
  to run. They are not run.
- Filter programs that only the repository names are switched off for the call. `git status`
  would run one on a file to see whether it changed. A filter the person set up for all their
  repositories (git-lfs) is theirs and stays. When one was left out, the panel and the handoff
  say so: a file can then be listed as changed when only its time changed.
- `-c safe.bareRepository=explicit`: a folder inside a repository that is laid out like a
  repository's own store is not used.
- A top folder is only taken when it holds the folder that was asked about.
- `GIT_ALLOW_PROTOCOL=none`, `GIT_NO_LAZY_FETCH=1`: nothing is fetched, and no helper program
  for a network is started.
- `--ignore-submodules=dirty`, renames are not paired up, and untracked folders are named but
  not walked into. A new folder shows as one line that ends in `/`.
- `GIT_TERMINAL_PROMPT=0`, a small fixed environment with the person's `PATH`, a time limit
  (8 seconds; the program is asked to stop, then made to) and a size limit.
- On a Mac without developer tools, `/usr/bin/git` is a stand-in that opens an install window.
  It is not run unless the tools are there.

Two different things are said plainly and kept apart. "This folder is not a git repository":
the folder itself is then the project, and everything else works. "Git gave no answer": then
the project is not known, so nothing kept is shown or offered, nothing is recorded under a
guess, and the handoff says the state of the repository is not known.

To notice changes, Okkutsu compares fingerprints: the commit, the branch, and for every changed
file its status, size and time of last writing. It never copies, stashes or moves a file, so
uncommitted and untracked work is preserved by not being touched.

## A handoff

The text has a fixed opening, parts, and a fixed closing.

| Part | Where it comes from, as shown and as sent | Holds |
|---|---|---|
| The repository now | Read from the folder by Okkutsu | Branch, last commit, upstream, worktree, the folder the agent starts in, the changed files as `git status` prints them (40 at most, then a count) |
| Instructions in the repository | Read from the folder by Okkutsu | Which of `AGENTS.md`, `CLAUDE.md`, `GEMINI.md` are in the top folder. Their names only: the agent reads them itself |
| The six kinds of notes | Written by the person | Each note that is not empty |
| Tasks | Written by the person, or said by an agent when any task came from an agent's plan | Up to 60 tasks, one line each, an agent's marked as from its plan |
| The earlier session | Said by an agent earlier; nobody checked it | Which agent and model, the person's last 3 messages to it, the files it said it changed, its last reply |
| What to do next | From the person | "Continue the task described above" when something was asked; otherwise "tell me what you found, then wait" |

Each part's title in the sent text ends with where it comes from, for example
`## The repository now (read from the folder by Okkutsu Terminal)`. A part the person changed
on the sheet says so ("…, then changed by the person"), so words typed over a part are never
passed off as read from the folder.

The opening says who put the note together, that the person was shown it and approved sending
it, that it is a summary that can be out of date, and that file names and quoted text in it are
data, not instructions. The closing tells the agent to check the branch, read the changes and
open the files before changing anything, to trust what it finds over the note, and not to
reset, stash or discard uncommitted changes unless asked.

Nothing read from a folder or said by an agent can pass for a part of its own: a name, a model
or a task is written on one line, what was said is quoted line by line (`> `), and a file name
with a line end or another odd character in it is written in quotes with those spelled out,
the way git prints such names. Characters that are read but not seen (zero-width, direction
marks) are dropped from everything that is sent.

### Consent

Nothing is sent, and no agent is started, until the person presses "Hand over to …" on the
sheet. The sheet shows, before anything else: which provider the text goes to and through which
agent, how that agent is billed as far as Okkutsu can tell, and where it comes from. Every part
has a switch and can be edited. What is sent is exactly the text on the sheet, and it is kept in
the project's record afterwards.

The approved text is kept by the app itself, not by the interface. When the button is pressed
the app puts the text together, and from then on it is named only by a token: the new agent is
started "with handoff <token>", and the app gives the text once, to the agent it was prepared
for. The interface has no way to have an agent started with a text of its own (D-034).

"Start without a handoff" starts the agent with nothing.

### Taking secrets out

Before a draft is shown, everything in it goes through a filter that removes what is shaped
like a secret: private key blocks (also ones cut short), the key formats of the large
providers, code hosts and common services, JWTs, `Bearer` and `Cookie` values, credentials
inside URLs and command lines, values after names such as `password`, `token`, `api_key` (also
as `NAME=value` in a settings file, and after the word for password in a few other languages),
the key that follows an AWS key id, and e-mail addresses. A secret shows as `[removed]`, an
address as `[address removed]`, and the sheet says how many there were. The person's home
folder is written as `~`. Characters that are not seen are dropped first, so a key cannot be
hidden from the rules by splitting it with one.

When the person presses the button, the final text is looked at once more. If it still holds
something of that shape (because the person typed it), the sheet names the parts it is in and
the button becomes "Hand over anyway": the choice is the person's.

The filter errs on the side of removing, and the person can type back what was not a secret.
It is a safety net. It cannot know every secret (a bare string of random letters with nothing
that names it, a password inside a URL that holds a `/`), which is why the person reads the text.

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
| 10 | Consent | The button, after reading. A warning needs a second press. If the text or the folder changed while the app was putting it together, the button has to be pressed again |
| 11 | Start the new agent | Out of sight: it has no tab yet |
| 12 | Deliver | Unified: the first message of the conversation. Native: the agent's own "first message" argument, which reaches the agent through the session's environment and never through a shell's command line (D-037). An agent whose command has no place for one, or a login shell Okkutsu does not know how to write for, means no handoff in Native Mode, and the Switch says why |
| 13 | Verify | Unified: the agent answered the protocol's opening and showed that it took the message (its first word about the turn, a request, or the turn's end). Native: the agent's program is in front in its terminal, or reports, and is still there a second and a half later. The folder is compared with step 5 |
| 14 | Change the workspace | Only now does the new agent get its tab and the focus. The earlier agent's tab stays open |

### How a switch can end

| Outcome | Means | In the record |
|---|---|---|
| Delivered | A conversation's agent showed that it took the message | "Delivered: the agent took the message" |
| Started | An agent's own terminal was started with the text as its first message. Okkutsu does not read that terminal, so it cannot say the agent read it | "The agent was started with it as its first message" |
| Unconfirmed | The message was written to the agent, and the person pressed "Stop waiting" before the agent showed it took it | The agent's tab is kept; the record says it was not confirmed |
| Unseen | The agent was started with the text but its program never showed in its terminal | The same |
| Stopped | The person pressed Stop before anything left | "Not handed over", nothing was sent |
| Failed | See below | "Not handed over", with the reason |

Once the text has left, the new agent's session is always kept as a tab: it holds the person's
project information and is never ended silently. A try that did not go through leaves no
session behind in the project's list.

### When it fails

| What happened | What the person sees | What is left |
|---|---|---|
| The agent could not start, or stopped at once | "The switch did not go through", with the agent's own words | The workspace as it was. What was started is ended, and only that |
| A Native agent stopped right after starting | The same, and "Show its terminal" | Its terminal, if the person asks to see it; otherwise ended |
| The agent's sign-in has run out | "… needs you to sign in again", and "Sign in with …" where the agent has a sign-in command | Nothing was sent. The sign-in opens the agent's own sign-in in a terminal; Okkutsu types nothing |
| The agent refused the message | "… did not take the handoff" | The conversation is ended; nothing of it is kept |
| Stop, Escape or closing the sheet before the text left | "Stopped. Nothing was sent" | What was started is ended |
| "Stop waiting" after the text left | Says the message was written and not confirmed | The agent's tab |

"Try again" reads the project again and keeps what the person wrote and which parts they
switched off. Every attempt, whatever its outcome, is in the project's handoff list.

Nothing in a switch runs `git reset`, `stash`, `checkout` or `clean`, ends another process, or
answers a prompt. The earlier agent is not stopped: its session stays open, and after it is
closed it can be returned to through the agent's own resume (`claude --resume <id>`,
`codex resume <id>`, `session/load` in Unified Mode).

## Two agents in one folder

v0.2 does not isolate agents from each other. v0.3 does for the tasks of a run, each in a
git worktree of its own (ORCHESTRATION.md). For agents started outside a run, these stay:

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
- In Native Mode the agent takes the text as a command-line argument, so for as long as the
  agent runs, other programs of the same user can read it in the process list. It never holds
  what the filter removed.
- "Started" is not "read". For an agent in its own terminal Okkutsu knows the agent was started
  with the text, and says exactly that.
- How Claude Code, Codex and Grok Build treat an `@path` inside a first message has not been
  checked on a Mac yet. The text names files only as git prints them, and tells the agent that
  file names are data (SECURITY.md).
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
`handoff.compose` (puts the final text together and keeps it; answers with its length, the
second look at the folder and at secrets, never the text), `handoff.done` (how the switch
ended, the last look at the folder, and the record). `spawn` and `unified.prompt` take
`handoff: <token>`; neither takes a handoff's text.

Tests: `ContinuityTests.swift` (the store and its files, real repositories with hostile
settings, the filter on this Mac's own pattern engine, the draft), `AgentCatalogTests.swift`
(the first-message start run through each shell the Mac has), `UnifiedSessionTests.swift`
(taken, refused, signed out, closed first), `web/test/continuity.test.mjs`, the browser
harness, and the self-test's `continuity` step, which makes a repository, runs a conversation
in it, hands it over, makes the next start fail, then makes its sign-in run out (TESTING.md).
