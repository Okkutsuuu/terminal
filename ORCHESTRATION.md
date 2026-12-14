# Orchestration

How several agents work on one project in Okkutsu Terminal (v0.3): what a run is, where each
agent works, how a task ends, how work comes back into the project, and what Okkutsu never
does. Decisions are D-047 to D-051. The security rules are in SECURITY.md ("Orchestration").

**State: done, in 0.3.0.** The rules, the git path, the host and the Agents panel are written,
reviewed twice on their own (once for security, once for correctness) and repaired. Two whole
runs with a stand-in agent pass in the self-test on macOS, in CI and on the development Mac.
A run with the real Claude Code and Grok Build was made once on the development Mac (commit
`d8215bf`, `scripts/acceptance.sh run`): 26 of 26 checks. 0.3.0 waits for the owner's word
before it is merged or published. RELEASE-READINESS.md says what was verified where, and what
that one run does not show.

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
| Task | One piece of work for one agent: `T1`, `T2`, … At most 12 in a run |
| Working copy | A git worktree made for a task, on a branch of its own, outside the project's folder |
| Brief | The first message a task's agent is given. Built by Okkutsu, readable before it is sent |
| Report | What the agent writes when it stops, in a file named for that one attempt. Said by the agent; nobody checked it |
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
| Assigned agent | Agent, mode, model, level: chosen in the Switch's own terms, from what is installed and allowed |
| Working area | A working copy of its own; another task's working copy, after that task; or the project's folder, to read |
| Permissions | May change files, or is asked not to. Okkutsu cannot stop an agent writing: it compares the folder afterwards and says so if a read-only task changed something |
| Tests | Whether the project's test command is run when the agent stops |
| Reviews | For a review task: the one task whose work it judges. A task has at most one review |
| Status | waiting, ready, brief (waiting for the person to read it), starting, working, checking, testing, waiting for you, done, failed, stopped |
| Attempts | How many sessions it has had, of how many allowed |
| Evidence | Files changed (git), test command with its exit status and time (measured), and the report (said by the agent) |

## A run, step by step

1. **Allow.** Before the first run the person says, in Settings under Agents or in the panel
   itself, which agents a run may start. The list is empty until they do.
2. **Draft.** The person adds tasks, or starts from "Plan, build, test, review" and edits it.
   Limits are set: agents at once (1 to 4, default 2), attempts per task (1 to 5, default 2),
   and, if they want one, a cost at which scheduling pauses. The project's test command is the
   person's own line, typed once per project.
3. **Start.** The run says, before anything starts: which agents take part, each with its
   provider and how it bills; that working copies are made from the last commit, so
   uncommitted changes in the folder are not in them; and that the agents will be given the
   task texts and the results of earlier tasks. A run that cannot start says why (a task
   without an agent, a review that does not come after its work, a circle of dependencies).
4. **Scheduling.** A task whose dependencies are done becomes ready. Ready tasks start in
   order while fewer agents are working than the limit and the task's working area is free.
   "Pause" stops new starts; agents that are working carry on.
5. **Brief.** Okkutsu builds the brief (below) and makes the task's working copy. The person
   reads each brief and presses Send. "Do not ask again for this agent in this run" is offered
   only for an agent whose use is known to come out of a subscription; where an agent bills
   an API key, or does not say how it bills, every brief is shown. While scheduling is
   paused no brief is offered.
6. **Working.** The agent runs as it always does: in its own terminal interface (Native Mode)
   or in a conversation (Unified Mode), in a tab that says which task it is for. Its
   permission questions are the person's to answer.
7. **Finished.** The agent writes its report file at the top of its working area. Okkutsu
   notices the file, reads it, and takes it out of the folder. A session that ends without
   one, or a conversation whose turn ends without one, is shown as stopped without a report,
   for the person to decide. Okkutsu does not read the terminal to guess.
8. **Checking.** Okkutsu commits what is in the working copy to the copy's own branch and asks
   git what changed since the attempt began. For a task asked not to change files, the folder
   is compared with how it was.
9. **Testing.** If the task asks for it, the project's test command is run in the working
   area, in a terminal tab the person can watch. Its exit status is the result. A test run
   that was ended from outside has no result, and is not called a failure.
10. **Outcome.**
    - Only a report that says `STATUS: finished` counts as finished. With passing tests (or
      none asked for) the task is done.
    - Tests fail: the task gets another attempt, with a brief that says so, until its attempts
      are used up. Then it is failed, and says why.
    - A review says "changes needed": the task it reviewed gets another attempt with the
      findings, then the review runs again. Both count attempts. When the reviewed task has
      none left it is failed.
    - A review with no clear verdict, an agent that says it is blocked, a report that does
      not say it finished, a start that failed: the task waits for the person. They can try
      again (with a note of their own), give it to another agent, call it done, or, for a
      review, approve or ask for changes in its place. What the person decided is said as
      theirs, never as checked.
11. **End.** When every task is done the run has ended. Tasks behind a failed task stay
    waiting, and the run says what it is waiting for. Nothing repeats by itself beyond the
    attempt limits.
12. **Review and bring in.** For each working copy: the list of changed files, the changes
    themselves, and whether they fit the project's branch as it is now. "Stage in my folder"
    brings the changes into the person's folder staged and uncommitted. The person commits.
13. **Clean up.** A working copy's folder is removed only after anything uncommitted in it is
    on its own branch. The branch is deleted in a second step.

## The brief

Built by the host from what is stored and from git, never from text the interface hands over
(the rule for handoffs, D-034 and D-037, kept: the interface can only name a brief by its
token). Parts, each marked with where it comes from:

- **Your task** (from the person): identifier, objective, the role's one line, requirements,
  acceptance criteria.
- **Where you work** (read by Okkutsu): the folder, its branch, and the rules of a working
  copy (stay in it, do not push, do not change branch). For a read-only task: change nothing;
  the folder is compared.
- **What came before** (read by Okkutsu): for each task this one depends on, the files git
  says changed and the test command's exit status.
- **What the agents before you reported** (said by an agent; nobody checked it): each
  earlier report, quoted.
- **Why this is another attempt**, when it is: the test command and its exit status (read by
  Okkutsu), the review's findings (said by an agent), or the person's own note.
- **How to judge**, for a review or a final check: the changes in the folder and the measured
  test result, not the report. A claim in a report is not evidence.
- **When you are finished**: write the report file, by the name given here, in this form.

```
STATUS: finished            (or: blocked)
VERDICT: approve            (review tasks only; or: changes)

## What I did
## Files changed
## Tests run and their results
## Problems that remain
## Risks
```

The brief the person reads is the brief that is sent: the host keeps the text and sends that,
for the agent it was written for, in the folder it was written for. A brief is refused, with
the reason, when its task has since gone to another agent, when its folder is no longer
there, when its agent is not allowed, or when a limit would be passed. Where project context
is on for the project, each brief that was sent is kept there word for word.

## Reports

- **A name of its own.** Each attempt reports in `OKKUTSU-REPORT-<task>-<word>.md`, where the
  word is twelve hexadecimal digits made for that attempt and told nowhere but in its brief.
  Only that file is read. A file with a report's name that some other agent wrote, or that
  lay in the folder before, is neither read nor kept: it is taken away before the work is
  committed.
- **How it is read.** Only a plain file, never what a link points at, and no more than 64 KB.
  It is taken out of the folder when read, so it is not part of the work.
- **How it is passed on.** Cut to 8,000 characters, with secrets filtered by the same filter
  as handoffs and the home folder not written out. In a later brief every line of it is
  quoted, whatever ends its lines, so no line of a report can pass for a heading of
  Okkutsu's own.
- **What is read from it.** Two words: `STATUS` (finished or blocked) and `VERDICT` (approve
  or changes), in its first twelve lines. Anything else is "not clear" and goes to the
  person. No command, path, branch name or setting is ever taken from a report.
- **Whose it is.** A report counts only for the session its task is working in. One that
  arrives from an earlier attempt's session is ignored.
- **What cannot be seen.** Where the person reads what an agent wrote in order to decide on
  it (a report, a review's findings, the changes), characters that cannot be seen or that
  turn text around are written out by their numbers. File names are written out the same way
  by the host.

## Working copies (git)

All of this is one small, separately reviewed part of the host (`GitWork`, D-048). Reading a
repository stays in `Git.read` with all its guards (D-033).

**Making.** `git worktree add -b okkutsu/<run>/<task> <path> <commit>`, from the commit the
project's folder is on. Kept in `~/.okkutsu/worktrees/<project>-<id>/`, outside the project,
readable only by the person, on a path without spaces because build scripts break on them. A
working copy has what git has: no installed packages, no ignored files, no uncommitted
changes. The run says so before it starts. A branch git made for a copy that then could not
be made is deleted again.

**One agent at a time in a copy.** A task that works "after T2, in T2's copy" starts only
when no other task is there, and Okkutsu closes an earlier attempt's session before the next
one starts in the same copy, and says so. A task that waits for the person keeps its copy:
nothing else starts there until they have decided.

**Committing an attempt's work.** Before an attempt and after it, what is in the copy is
committed to the copy's own branch by Okkutsu, under its own name, unsigned, with hooks off.
Refused when the copy is no longer on its branch (asked by the branch's full name, so a tag
of the same name changes nothing), and when the copy's settings point git at another folder.

**Looking.** The changed files and the changes are read between two commits named by their
own ids. Up to 500 files and 4,000 lines are shown. When there is more, the review says how
much it does not show and gives the `git diff` line that shows it all, and "Stage in my
folder" asks a second time.

**Bringing in.** Staging is not a merge.

1. Git works out, in its own store, what the copy's branch and the folder's commit make
   together (`git merge-tree --write-tree`, both commits by their ids). No folder is touched.
   If they do not fit, the files are named and nothing is brought in.
2. When the person presses "Stage in my folder", the same is worked out again from the two
   commits they were shown, and must give the same result. If the copy or the folder has
   moved on since they looked, they are asked to look again.
3. That result is put into the folder staged and uncommitted (`git read-tree -m -u`), the step
   a checkout is made of. It reads none of the settings a merge obeys, so nothing a
   repository or an agent wrote there can stash the person's work away, run a program to
   check a signature, or turn the staging into a commit.
4. Git refuses, and changes nothing, where that would overwrite an uncommitted change or an
   untracked file. Okkutsu also refuses where a file that git *ignores* lies in the way (a
   settings file with keys in it, say), because git itself would replace such a file without
   a word.

No commit is made on the person's branch, and their other uncommitted work stays where it is.

**Removing.** In order: a copy that the run still has work to do in is not removed, nor one
with a session open in it. What git ignores in the copy is on no branch, so the person is
told how many such files go with the folder, and asked. What is uncommitted is committed to
the copy's branch. Then `git worktree remove`, never forced, and only for a folder under
Okkutsu's own place that git itself lists for this repository: never what a link put in its
place points at. A copy whose folder was taken away by hand is only forgotten, and only that
one. Deleting the branch is a second step. It needs no question when the branch holds no
change, or when its changes are still in the person's folder as they were staged (or
committed since). Otherwise the person is told how many commits and files would be lost.

**Programs a repository names.** These commands run with the repository's hooks off, without
prompts, and without the network. Beyond that:

| The repository's own settings name | What Okkutsu does |
|---|---|
| A filter program for its files (`filter.<name>.clean`, `.smudge`, `.process`) | Makes no working copies there, commits nothing and brings nothing in: committing a file without its filter could put it into git unprotected. The run works as in a folder without git, and the panel says why |
| A merge program (`merge.<name>.driver`) | Does not work out or stage a merge there, and gives the `git merge --squash` line for the person to run themselves |
| Git LFS as `git lfs install` sets it up | Left on: those lines run the person's own Git LFS. Nothing is downloaded: a file whose content is not on this Mac stays its small pointer file, and the review says so |
| A program for Git LFS to run (`lfs.extension`, a custom transfer program) | Git LFS is switched off with the rest |

What the person set up for all their repositories is theirs and stays on.

## Without git

A folder that is not a repository, has no commit yet, or names filter programs of its own has
no working copies. Tasks run one at a time in the folder itself, and the panel says that
Okkutsu cannot show what each one changed or keep agents apart there. Reviewing and bringing
in are not offered.

## What is shown

The **Agents** control in the bar says how many are working and how many need the person. It
opens the run:

- for each task: agent, model, provider and billing, the task, its status and attempt, the
  folder it works in and its branch, what waits for the person (a brief to read, a verdict to
  give), evidence, and usage where the agent reports it;
- for the run: start, pause, resume, end; the limits; the test command; a log of what happened;
- for a task: read its brief, stop, go to its tab, check its work, try again, give it to
  another agent, call it done, and for a review: approve or ask for changes;
- for each working copy: look at the changes, stage in my folder, remove the folder, delete
  its branch.

Details open where they are asked for. The panel fits a 13-inch display, and a question keeps
the keyboard's place.

**Usage.** A conversation (Unified Mode) shows what the agent reports through the protocol:
tokens in context, the window's size, and cost when given. An agent in its own terminal
reports nothing Okkutsu may read, and the task says so: "Not available: in its own terminal
it reports usage to you, not to Okkutsu. Ask it there." Okkutsu counts what it can measure:
attempts, and how long the tests took. Nothing is estimated, and no account page is read.

## Safeguards

| Safeguard | Default | Where it is kept |
|---|---|---|
| Agents a run may start | None | Settings. The host starts no other, and no agent is ever put in another's place |
| Agents working at once | 2 (1 to 4) | The run. The host counts the sessions it started and refuses more |
| Attempts per task | 2 (1 to 5) | The run. The host counts starts and refuses more; the interface follows the host's count |
| Read each brief before it is sent | On | The run, per agent. Can be waved through only for subscription billing |
| An agent billed by API key, or by nobody knows what | Shown every brief | Cannot be switched off |
| Cost at which scheduling pauses | None | The run. Counts only what a conversation's agent reports; where nothing is reported the limit cannot bite, and the panel says so |
| A change of agent | The person's | Only the person gives a task to another agent, from those they allowed. Its row then names that agent's provider and billing, and its brief is shown before it is sent, unless they already said not to be asked for that agent in this run |

These limits are counted from what the host itself did. They hold against a mistake in the
interface's rules and against anything an agent wrote. They are not a wall against the
interface, which is Okkutsu's own code (SECURITY.md).

## What is kept, and what comes back

The run is kept per project, readable only by the person: the tasks as written, the limits,
the log, each task's evidence. The host keeps its own record beside it, which the interface
cannot rewrite: the working copies that exist, and how often each task was started. A record
that cannot be read is put aside under another name, not written over.

Quitting Okkutsu in the middle of a run loses nothing. The run comes back paused. A task that
was working waits for the person, with its working copy as the agent left it. Nothing starts
again by itself. When only the window started over and the sessions kept running, the run
takes back the sessions the host lists for it, follows the host's count of attempts, and
picks up a report that was read while it was away.

## What Okkutsu never does

- Answer an agent's permission question, or type into an agent.
- Start an agent with a text the person could not have read, or an agent they did not allow.
- Take a command, a path, a branch name or a setting from what an agent wrote.
- Call work correct because an agent said so.
- Commit to, merge into, reset or rebase the person's branch. Delete a branch it did not make.
- Run `git merge`, push, fetch, or force anything.
- Overwrite a file in the person's folder, tracked, untracked or ignored.
- Remove a working copy that holds work found nowhere else, without asking.
- Resolve a conflict, or retry beyond the limits.
- Fall back to another agent, another provider or another way of billing.
- Run a program that a repository names.

## Known limits

- **A working copy is not a sandbox.** The agents of a run share the repository's branches,
  settings and object store through their working copies, and each can write anywhere the
  person can. What Okkutsu promises is about its own steps: what it commits, shows and stages.
  An agent that misbehaves on purpose can still change another copy; the review shows what
  ends up on a branch, and nothing reaches the person's folder unseen.
- **A read-only task is asked, not forced.** Okkutsu compares afterwards and says what changed.
- **Two agents may read the project's folder at once** in a repository. Changes found there
  while a read-only task worked are listed as made "by it, by you or by another agent":
  Okkutsu cannot tell which.
- **Git older than 2.38** cannot work out a merge without touching a folder. Bringing in is
  then not offered, and the panel says why.
- **Other programs a person's own global settings start** on a repository's say-so are not
  known to Okkutsu beyond Git LFS.
- **Started means seen to start.** A task counts as started once its agent has shown that
  it took its brief. An agent in a conversation that says nothing at first keeps the brief's
  sheet at "Stop waiting" for up to two minutes; after that, or when the person stops
  waiting, the task is at work and Okkutsu says that its agent was given the brief but has
  not been seen to start yet.
- **Cost** is only what an agent reports about its own conversation. An agent in its own
  terminal reports none, so a cost limit does nothing for it.

## Acceptance criteria for v0.3

Each is checked by the self-test's `orchestration` step with a stand-in agent on macOS, by
the Swift tests with the real git, or by the interface tests, as TESTING.md lists.

1. A run with at least three tasks and two agents can be written, started, paused and resumed.
2. Two build tasks work at the same time in two working copies; the person's folder is
   byte-for-byte what it was until they bring the work in.
3. A task is done only on evidence: a changed-files list from git, and the test command's
   exit status where asked for.
4. A failing test sends a task back with a brief that says so, and stops at the attempt limit.
5. A review that asks for changes sends the reviewed task back; the loop stops at the limit.
6. A brief is readable before it is sent; a report is passed on marked as unchecked.
7. An agent that fails to start, loses its sign-in, or ends without a report leaves the task
   waiting for the person, with the reason; the rest of the run carries on where it can.
8. Bringing in shows the changes first, refuses on conflict, and leaves the result staged.
9. Removing a working copy never loses work without a confirmation that names it.
10. Quitting Okkutsu in the middle of a run loses nothing: the run comes back paused, with
    every working copy as it was.
11. No more agents run than the limit, no task starts more often than its attempts, and no
    agent starts that the person did not allow, even if the interface asks.
12. A folder without git gets the one-at-a-time flow and an explanation.
