# Orchestration

How several agents work on one project in Okkutsu Terminal (v0.3): what a run is, where each
agent works, how a task ends, how work comes back into the project, and what Okkutsu never
does. Decisions are D-047 to D-051. The security rules are in SECURITY.md ("Orchestration").

**State: design, being built.** Nothing here is in a released version yet.

## In one paragraph

The person writes down tasks, gives each to an agent, and starts the run. Okkutsu starts each
task's agent when the tasks it needs are done, in a working copy of the project made for it,
with a brief the person can read first. When the agent says it is finished, Okkutsu looks at
what actually changed, runs the project's tests if the task asks for that, and only then calls
the task done. A review task can send work back, a set number of times. Nothing reaches the
person's own folder until they look at the changes and say so, and then it arrives staged,
not committed. Okkutsu answers no agent's question, at any point.

## Words

| Word | Meaning |
|---|---|
| Run | A set of tasks for one project, with its limits. One run per project at a time |
| Task | One piece of work for one agent: `T1`, `T2`, … |
| Working copy | A git worktree made for a task, on a branch of its own, outside the project's folder |
| Brief | The first message a task's agent is given. Built by Okkutsu, readable before it is sent |
| Report | What the agent writes when it stops: `OKKUTSU-REPORT.md`. Said by the agent; nobody checked it |
| Evidence | What Okkutsu itself read or measured: which files changed (git), how the tests ended (exit status) |
| Attempt | One session of an agent on a task. A task has a limit of attempts |

## A task

| Field | Holds |
|---|---|
| Identifier | `T1`, `T2`, … unique in the run |
| Objective | One line: what is to be done |
| Requirements | Free text from the person |
| Acceptance criteria | Free text from the person: how to tell it is done |
| Dependencies | The tasks that must be done first |
| Role | plan, build, test, review, repair, verify or other. A role only sets defaults and wording |
| Assigned agent | Agent, mode, model, level: chosen in the Switch's own terms, from what is installed |
| Working area | A working copy of its own; another task's working copy, after that task; or the project's folder, to read |
| Permissions | May change files, or is asked not to. Okkutsu cannot stop an agent writing: it compares the folder afterwards and says so if a read-only task changed something |
| Tests | Whether the project's test command is run when the agent stops |
| Reviews | For a review task: the task whose work it judges |
| Status | waiting, ready, brief (waiting for the person to read it), working, checking, testing, done, failed, stopped |
| Attempts | How many sessions it has had, of how many allowed |
| Evidence | Files changed (git), test command with its exit status and time (measured), and the report (said by the agent) |

## A run, step by step

1. **Draft.** The person adds tasks, or starts from "Plan, build, test, review" and edits it.
   Limits are set: agents at once (1 to 4, default 2), attempts per task (1 to 5, default 2).
   The project's test command is the person's own line, typed once per project.
2. **Start.** The run says, before anything starts: which agents take part, each with its
   provider and how it bills; that working copies start from the last commit, so uncommitted
   changes in the folder (counted) are not in them; and that the agents will be given the
   task texts and the results of earlier tasks.
3. **Scheduling.** A task whose dependencies are done becomes ready. Ready tasks start in
   order while fewer agents are working than the limit and the task's working area is free.
   "Pause scheduling" stops new starts; agents that are working carry on.
4. **Brief.** Okkutsu builds the brief (below). By default the person reads each one and
   presses Send; "do not ask again for this agent in this run" is offered on the sheet. An
   agent that bills an API key is always asked about.
5. **Working.** The agent runs as it always does: in its own terminal interface (Native Mode)
   or in a conversation (Unified Mode). Its permission questions are the person's to answer.
6. **Finished.** The agent writes `OKKUTSU-REPORT.md` at the top of its working area. Okkutsu
   notices the file, reads it, and takes it out of the folder. A session that ends without one,
   or a conversation whose turn ends without one, is shown as "stopped without a report: is it
   finished?", for the person to decide. Okkutsu does not read the terminal to guess.
7. **Checking.** Okkutsu reads git in the working area: files changed, commits made. For a
   task asked not to change files, the folder is compared with how it was.
8. **Testing.** If the task asks for it, the project's test command is run in the working
   area, in a terminal tab the person can watch. Its exit status is the result.
9. **Outcome.**
   - Tests pass (or none were asked for): the task is done.
   - Tests fail: the task gets another attempt, with a brief that says so, until its attempts
     are used up. Then it is failed, and says why.
   - A review says "changes needed": the task it reviewed gets another attempt with the
     findings, then the review runs again. Both count attempts. When the reviewed task has
     none left it is failed.
   - A review with no clear verdict, an agent that says it is blocked, a start that failed: the
     task waits for the person, who can try again, give it to another agent, or call it done.
10. **End.** When every task is done the run has ended. Tasks behind a failed task stay
    waiting, and the run says what it is waiting for. Nothing repeats by itself beyond the
    attempt limits.
11. **Review and integrate.** For each working copy: the list of changed files, the diff, and
    whether it would conflict with the project's branch as it is now. "Stage in my folder"
    brings the changes into the person's folder staged and uncommitted. The person commits.
12. **Clean up.** A working copy is removed only after anything uncommitted in it has been
    committed to its own branch. The branch is deleted only once integrated, or when the
    person confirms.

## The brief

Built by the host from what is stored and from git, never from text the interface hands over
(the rule for handoffs, D-034 and D-037, kept). Parts:

- **Your task**: identifier, objective, requirements, acceptance criteria, the person's words.
- **Where you work**: the folder, its branch, and the rules of a working copy (stay in it, do
  not push, do not change branch). For a read-only task: change nothing; the folder is compared.
- **What came before**: for each task this one depends on, the facts Okkutsu checked (files
  changed, test result) and, marked "said by an agent; nobody checked it", that agent's report.
- **Why there is another attempt**, when there is: the test command and its exit status, or
  the review's findings (said by an agent).
- **For a review**: judge the changes in the folder and the measured test result, not the
  report. A claim in a report is not evidence.
- **When you are finished**: write `OKKUTSU-REPORT.md` in this form.

```
STATUS: finished            (or: blocked)
VERDICT: approve            (review tasks only; or: changes)

## What I did
## Files changed
## Tests run and their results
## Problems that remain
## Risks
```

Everything an agent wrote is passed on quoted, cut to size, with secrets filtered by the same
filter as handoffs, and never as an instruction. The two words Okkutsu reads from a report,
`STATUS` and `VERDICT`, each have two accepted values; anything else is "not clear" and goes
to the person.

## Working copies (git)

- Made with `git worktree add -b okkutsu/<run>/<task> <path> <commit>`, from the commit the
  project's folder is on when the run starts.
- Kept in `~/.okkutsu/worktrees/<project>-<id>/`, outside the project, readable only by the
  person. A path without spaces, because build scripts break on them.
- A working copy has what git has: no `node_modules`, no ignored files, no uncommitted
  changes. The run says so before it starts.
- One agent at a time in a working copy. A task that works "after T2, in T2's copy" starts
  only when T2's session there has ended; Okkutsu closes a finished task's session before the
  next one starts in the same copy, and says so.
- The person's folder, branch, history, untracked files and uncommitted changes are not
  touched by any of this. `git worktree add` writes inside `.git` only.

**Integrating.** In order: anything uncommitted in the working copy is committed to its own
branch (a snapshot, by Okkutsu, on the `okkutsu/…` branch only); `git merge-tree` tells
whether it would conflict with the project's current commit, without touching any folder; if
it would, nothing is merged and the files are named; if not, `git merge --squash` stages the
result in the person's folder. Git itself refuses when that would overwrite uncommitted work
there, and Okkutsu passes its refusal on. No commit is made on the person's branch.

**Removing.** Uncommitted work is first committed to the working copy's branch, so removing a
copy loses nothing; then `git worktree remove`, never with `--force`. Deleting the branch is
a second step: offered once the work was integrated, and otherwise only after a confirmation
that names what would be lost.

**Git programs.** These commands run with the repository's hooks off and without prompts.
Filters the person configured (Git LFS) are left on, since a checkout without them would be
wrong. Reading stays in `Git.read` with all its guards (D-033).

## Without git

A folder that is not a repository, or has no commit yet, has no working copies. Tasks run one
at a time in the folder itself, and Okkutsu says that it cannot show what changed or keep
agents apart there. Reviewing and integrating are not offered.

## What is shown

The **Agents** control in the bar says how many are working and how many need the person. It
opens the run:

- for each task: agent, model, provider and billing, the task, its status and attempt, the
  folder it works in and its branch, what waits for the person (a brief to read, a question in
  the agent's own interface, a verdict to give), evidence, and usage where the agent reports it;
- for the run: start, pause scheduling, resume; the limits; the test command;
- for a task: start, stop, open its session, review its changes, try again, give it to
  another agent, call it done;
- for each working copy: review, stage in my folder, remove.

**Usage.** A conversation (Unified Mode) shows what the agent reports through the protocol:
tokens in context, the window's size, and cost when given. An agent in its own terminal
reports nothing Okkutsu may read: the run says "not reported; ask the agent itself". Okkutsu
counts what it can measure: attempts, and time worked. Nothing is estimated.

## Safeguards

| Safeguard | Default | Where |
|---|---|---|
| Agents working at once | 2 (1 to 4) | The run; the host refuses more, whatever the interface asks |
| Attempts per task | 2 (1 to 5) | The run; the host counts starts and refuses more |
| Read each brief before it is sent | On | The run, per agent |
| Agents that may be given tasks | Those the person assigned | No agent is ever substituted for another |
| An agent billed by API key | Asked every time | Cannot be switched off |
| Spending limit | Not offered | No agent reports spending in a way Okkutsu can hold it to; a control that could not work is not shown |

## What Okkutsu never does

- Answer an agent's permission question, or type into an agent.
- Start an agent with a text the person could not have read.
- Take a command, a path, a branch name or a setting from what an agent wrote.
- Call work correct because an agent said so.
- Commit to, merge into, reset or rebase the person's branch. Delete a branch it did not make.
- Remove a working copy that holds work found nowhere else.
- Resolve a conflict, or retry beyond the limits.
- Fall back to another agent, another provider or another way of billing.

## Acceptance criteria for v0.3

1. A run with at least three tasks and two agents can be written, started, paused and resumed.
2. Two build tasks work at the same time in two working copies; the person's folder is
   byte-for-byte what it was until they integrate.
3. A task is done only on evidence: a changed-files list from git, and the test command's
   exit status where asked for.
4. A failing test sends a task back with a brief that says so, and stops at the attempt limit.
5. A review that asks for changes sends the reviewed task back; the loop stops at the limit.
6. A brief is readable before it is sent; a report is passed on marked as unchecked.
7. An agent that fails to start, loses its sign-in, or ends without a report leaves the task
   waiting for the person, with the reason; the rest of the run carries on where it can.
8. Integrating shows the diff first, refuses on conflict, and leaves the result staged.
9. Removing a working copy never loses work without a confirmation that names it.
10. Quitting Okkutsu in the middle of a run loses nothing: the run comes back paused, with
    every working copy as it was.
11. No more agents run than the limit, and no task starts more often than its attempts, even
    if the interface asks.
12. A folder without git gets the one-at-a-time flow and an explanation.
