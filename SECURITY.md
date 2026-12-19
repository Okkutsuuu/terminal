# Security

Last updated 14 December 2026. Applies to 0.3.0: v0.1.1, v0.2 (agents in two modes, project
context, handoffs, pictures, the Stage's sites and profiles), v0.2.1 (motion) and v0.3
(orchestration). The audit behind the v0.1.1 changes is [AUDIT-V0.1.md](AUDIT-V0.1.md); what
each later review found is under "Independent reviews" below. Verification status of each
control is in [FEASIBILITY.md](FEASIBILITY.md) and [TESTING.md](TESTING.md).

Okkutsu runs privileged local terminals and authenticated internet content in one app. The line
between them is the most important boundary in the product.

## Assets

| Asset | Where it lives |
|---|---|
| Shell execution (PTYs, spawning processes) | Host process only |
| Source code and files on disk | Reached only through PTY sessions the person drives |
| Environment variables, AI credentials (`~/.claude`, `~/.codex`, API keys in env) | Inherited by PTY children; never sent to any web view |
| Agent permission prompts | Inside the agent's own TUI, in the terminal |
| Stage sign-ins (site cookies) | The Stage's own website data stores, one for each Stage profile (D-042), apart from the interface, from each other and from any browser |
| Okkutsu settings, recent projects, window layout | `~/Library/Application Support/Okkutsu/` |
| Recent terminal output (the last 512 KB per session, for recovery; D-022) | Host memory only; never written to disk, gone when the session ends |
| Agent sign-ins (subscription logins, tokens, API keys) | With each agent, where the agent keeps them. Okkutsu holds none, reads none and passes none on |
| A Unified conversation (messages, tool reports) | Host memory, for redrawing; the agent's own store, on the agent's terms |
| Project context (notes, tasks, session list, handoffs; CONTINUITY.md) | `~/Library/Application Support/Okkutsu/continuity/`, one file per project, the person's account only (0700 / 0600) |
| A picture waiting to be sent with a message (D-039) | Host memory only, until it is sent, removed or its conversation ends |
| A picture saved for a terminal (D-040) | A private folder for this run in the person's temporary folder (0700 / 0600), removed with the picture, the session or the run |

## Trust zones

```
 ┌───────────────────────── Host process (Swift, native) ─────────────────────────┐
 │  PTY sessions · process management · settings store · agent event socket       │
 │                                                                                 │
 │   ▲ WKScriptMessageHandler "okkutsu"                 ▲ isolated-world handler   │
 │   │ (validated: main frame, okkutsu://app only)      │ "stage" (read-only report)│
 ├───┼───────────────────────────────┐   ┌──────────────┼──────────────────────────┤
 │ Interface web view  (TRUSTED)     │   │ Stage web view  (UNTRUSTED)              │
 │ okkutsu://app/ bundled files only │   │ remote sites, own data store,            │
 │ strict CSP, no network            │   │ no handlers in the page world            │
 └───────────────────────────────────┘   └──────────────────────────────────────────┘
```

1. **Host** (trusted). Owns every privileged capability.
2. **Interface web view** (trusted, privileged). Renders the chrome and terminals with xterm.js.
   Loads only files bundled in the app through the `okkutsu://app/` scheme. Content Security
   Policy forbids network access, remote scripts, frames and form posts. Navigation away from
   `okkutsu://app/` is cancelled.
3. **Stage web view** (untrusted). Remote sites. Separate WebKit web view and website data store.
   No message handlers exist in the page's JavaScript world. Okkutsu's control script runs in an
   isolated `WKContentWorld` the page cannot see. Navigation is limited to web schemes; pop-ups
   never create windows.

4. **An agent's program in Unified Mode** (untrusted input, the person's own tool). It is the
   person's own installed agent, started as they would start it, speaking the Agent Client
   Protocol on its standard input and output. Everything it sends is data: text is drawn as
   text, never as HTML, a link opens in the person's browser only when pressed, and nothing it
   sends is run. Okkutsu offers it no file or terminal service of its own (the protocol's
   client capabilities are left empty), so it works through its own tools and its own
   permission rules, exactly as it does in its terminal.
5. **A repository on disk** (untrusted input). Its settings and file names are data. Git is run
   in it read-only, with the programs it can name switched off (D-033).
6. **The picture helper** (untrusted, holds nothing of Okkutsu's). A third web view, in no
   window, with no message handler, no stored data and an empty page that may load nothing.
   Pictures are opened there and nowhere else. Only pixels come back from it, checked like a
   stranger's, and the host writes every picture file that is used from them (D-038).

## Rules

- Remote content never loads in the interface web view. Links found in terminal output open in
  the person's browser, not in the interface.
- The Stage has no path to the PTY, the file system, settings or agent events. What crosses
  from a page to the host is one small report, read by Okkutsu's script in a world the page
  cannot see and checked again by the host: the page's title and address, the title and artist
  the page gives its media, whether media is playing, whether it is muted, and the size and
  place of the video. The host keeps only those fields, only as text, yes-or-no or number,
  each text as one line of at most 300 characters with nothing unseen in it, and passes them
  on at most ten times a second. The only things the host does to the Stage are: load a URL,
  pause/suspend media through WebKit's API, set muted, show, hide, float, dock, and take a
  still picture of it to draw under an open panel.
- The Stage names the site from the address of the page that has arrived, not from an address
  a load is still on its way to, and never from the page's own words. A platform's name and
  its tested controls go only to its own hosts over https on the usual port; any other page
  is named by its own address, cut at the front if long, and marked when it is not https
  (D-045).
- The page itself is always a web address. Only a frame inside a page may be made of the
  page's own data (`about:`, `blob:`, `data:`).
- The host's interface message handler accepts messages only from the main frame of
  `okkutsu://app`. Anything else is rejected and counted.
- Okkutsu never shows password fields for other services, never imports or reads browser cookies,
  never spoofs another browser's user agent to get past a sign-in block, and never bypasses DRM,
  ads or platform restrictions.
- Where a site refuses sign-in in an embedded view, the documented fallback is used: watch signed
  out in the Stage, or open the site in the person's browser.
- The Stage opens no windows. A window a page asks for by script is not created, so there is
  never a second web view for remote content; the Stage says that it was asked (D-043).
- A page opened in the person's browser is the browser's. Okkutsu passes the address and nothing
  else, takes nothing back, and says that what plays there is outside its control.
- A Stage profile is a website data store of its own (D-042). Changing profile makes a new web
  view and lets the old one go; the new one starts at a front page, never at the address the
  other account was on. Signing the profile in use out does the same, and closes the old web
  view before the data is removed. A web view that was let go keeps a delegate that refuses
  every load, window and capture, so a page still running in it can go nowhere (D-045).
- Removing a profile empties its store and then removes it. Where WebKit will not let the
  store go yet, the emptied store stays until a later launch, and Settings says so. Okkutsu
  removes only stores it listed for removal itself, never Main's and never one a profile on
  the list uses; ids are checked again before each removal. One exception, which the person
  asks for: "Clear Stage website data" also empties and removes every store WebKit holds for
  Okkutsu that no profile uses.
- The address the Stage was showing is kept with the profile it was open in, and opened again
  only in that profile.
- Pause and mute from Okkutsu, and Smart Focus quieting, exist only on a platform where they
  were tested on a Mac (D-041). Elsewhere Smart Focus notifies and touches nothing.
- Okkutsu never approves an agent action, never sends keystrokes to an agent on its own, and shows
  no Approve or Deny of its own. The host writes to a PTY only two kinds of bytes: what the person
  types or pastes, and terminal protocol replies a terminal is expected to give (device attributes
  from xterm.js, the `OSC 7501;?` capability reply from the host). Neither can answer a prompt.
- Pasted text cannot end its own paste. When a program has bracketed paste on, every "end of
  paste" marker inside the pasted text is removed before it is sent, so text copied from a web
  page cannot make part of itself arrive as typed commands. This holds for the menu, the shortcut
  and paste events from the page.
- The Stage is refused the microphone and camera without asking, and a Stage page that crashes
  its process twice in ten seconds is not loaded a third time.
- Status reports and notifications in terminal output (OSC 7501, 9, 99, 777) can be written by
  any program in the session, so they only ever change what is shown and what media does. Nothing
  is approved, typed or run because of them.
- Agent hooks are installed only after explicit consent on a sheet that shows the exact file and
  lines. Existing configuration is never overwritten. Removal is offered.
- Agent state is read from terminal output (OSC 7501), not from a channel an outside process can
  write to. Status messages are display text only; they are never executed or used as commands.
- The optional agent event socket is a Unix domain socket in a directory only the user can read (mode 0700,
  socket 0600), with a per-launch token passed to sessions through the environment. Events are
  data; nothing received on the socket can cause command execution.
- No telemetry. Nothing leaves the Mac except what the person's own sessions and the Stage's sites
  do.

### Agents in two modes (v0.2)

- Okkutsu never extracts, copies, stores or reuses an agent's sign-in. It starts the person's
  own agent program; the agent signs itself in. Where a provider does not allow its sign-in to
  be driven by another app, that agent is offered in Native Mode only, and the Switch says why
  (D-027, PROVIDERS.md).
- An agent is asked about itself only through its own commands (version, sign-in status, model
  list), each with a time limit. Its files are never read. Of the answers only the kind of
  sign-in is kept; account names, addresses and key fragments in them are dropped.
- Environment variables that silently change who pays (`ANTHROPIC_API_KEY` and the like) are
  detected by name only and shown as API billing. Their values are never read into the
  interface, logged or stored. Okkutsu never switches a subscription to API billing itself.
- A permission request in a Unified conversation is shown with the agent's own choices and
  answered only by the person pressing one. There is no "allow all" of Okkutsu's own, no
  timeout that answers, and no switch, restart or handoff answers it (D-029).
- A program found under an agent's name is asked for its version first; one that does not
  answer like that agent is said to be another program with that name, and is not offered.
- A line from an agent longer than 32 MB ends that conversation. A conversation keeps at most
  1,500 items in memory, and one message stops growing at 512 KB.

### Project context and handoffs (v0.2, CONTINUITY.md)

- Project context stays on the Mac. No agent, provider or server sees it unless the person
  hands it over, and then only the text they approved on the sheet.
- Before anything goes to another provider's agent, the person is shown where it goes, how that
  agent is billed, and the exact text. Nothing is started and nothing is sent before they press
  the button. What was sent is kept, word for word, in the project's record.
- The approved text is kept by the host and named by a token. `spawn` and `unified.prompt` take
  the token, never a handoff's text; the host gives the text once, to the agent it was prepared
  for, and only when the approval made it ready. The interface cannot pass off words of its
  own as a handoff. (The one other first message is what the person types in the Launchpad's
  composer: see "The Launchpad's composer" below.)
- Secrets are excluded by default: text shaped like a key, token, password, credential in a
  URL or e-mail address is removed before a message, reply or plan is stored and before a draft
  is shown, and looked for again before sending. Text is filtered before it is shortened. The
  filter is a safety net; the reading is the control.
- A handoff reaches an agent only as a first message through what the agent supports. It is
  never typed into a terminal, and never written into a command line a shell reads: in Native
  Mode it travels in the new session's environment and is handed to the agent as one argument
  (D-037). Control characters and characters that are read but not seen are stripped from it.
- What a handoff holds from the folder or from an agent is data: every part says where it
  comes from, names are written on one line, odd file names in quotes, and what an agent said
  is quoted. None of it can pass for a part of its own or for the person's words.
- A handoff does not leave from an agent that is working or waiting for an answer. What an
  agent reports about itself can hold a handoff back; it can never cause one. A switch ends
  only the session it started itself, and only before the text has left; afterwards that
  session is kept, because it holds the person's information.
- "Delivered" is only said when the agent showed it took the message. An agent started in its
  own terminal is said to be "started", which is all Okkutsu can see.

#### Reading a repository

A repository is content from somewhere else: cloning one and opening its folder must not run
its code. Git is run read-only and with nothing the repository chose (D-033):

- no lock and no index write (`GIT_OPTIONAL_LOCKS=0`), no prompt, time and size limits;
- no hooks, no file-watching helper (`core.fsmonitor`, `core.hooksPath`);
- no filter program that only the repository names (it is switched off for the call, and the
  reading says so); the person's own, set for all their repositories, stay;
- no store that merely lies in a folder (`safe.bareRepository=explicit`), and no top folder
  that does not hold the folder asked about (`core.worktree`);
- no network and no helper for one (`GIT_ALLOW_PROTOCOL=none`, `GIT_NO_LAZY_FETCH=1`);
- submodules and untracked folders are not walked into.

No `reset`, `stash`, `checkout` or `clean` exists anywhere in Okkutsu. When git gives no
answer, nothing is assumed: no project is shown, offered or recorded under a guess.

#### The record on disk

- One file per project, readable by the person's account only from the moment it exists,
  replaced whole, never written through a link. Its name is a hash, not the project's name.
- Every text and list in it has a limit, applied on every read as well as every write, so a
  file made by something else cannot make Okkutsu hold or send more than its limits.
- A file that cannot be read is moved aside and reported, never written over.
- The person can read, edit, export, clear and switch off project context, per project and for
  all projects. Off means nothing more is written, and forgetting everything keeps the off
  switches.
- The repository never contains credentials, tokens, personal paths or private machine details.

### Pictures (v0.2, Okkutsu Vision; D-038 to D-040)

- The clipboard is asked once, by the host, when the person pastes. A picture on it is read
  only after a session has said it takes it. Nothing watches the clipboard, and Vision never
  writes to it.
- A picture stays on the Mac until the person sends it: with their message in a conversation,
  or by pressing Return on a path in a terminal. Okkutsu has no server and uploads nothing.
- No picture a person gave is decoded in the host. It is opened in the picture helper
  (zone 6), which gives back plain pixels and nothing else. The host checks that there are
  exactly as many pixels as the size says, within the bounds, and writes the PNG or JPEG
  itself. The interface only ever shows pictures the host wrote that way; so does a file an
  agent reads and an image block an agent is sent. A picture that fails the check, takes too
  long or ends the helper's process is refused.
- What a file is, is told from its first bytes. SVG and PDF are never opened as pictures. A
  picture that says it has more than 100 million pixels is not opened.
- A picture's bytes never go into a terminal. A terminal gets a path as text, escaped for
  shells of the sh family and fish, the way Terminal escapes a dropped file. A path with a
  control character in it is not typed at all (a new line in a file's name would arrive as
  the Return key), nor one with characters that are read but not seen.
- The path goes through the terminal's ordinary paste, so a program that asked for bracketed
  paste gets it as one paste, and Okkutsu never presses Return.
- A file dropped on a terminal, or pasted there after being copied in the Finder, is typed as
  its own path and is not opened, copied or redrawn; when it is a picture, the strip says so.
  Every other way of giving a picture redraws it.
- A picture that arrives late never moves the keyboard: what the person types next goes where
  they are, not into a message box behind a panel or beside another session.
- Okkutsu says "received" only when an agent showed work on the message the picture went
  with, or answered it. If the agent stopped first, it says that it is not known. For a
  terminal it says the picture was saved and where its path is, never that it was attached.
- The interface cannot name a file to the host. Pictures are named by ids the host made; the
  files the host can be made to read are only those the person dropped, chose in the system's
  file panel, or had on the clipboard when they pasted. Dropped paths stay in the host and are
  used once. The interface is given previews, the path text to put where the person types,
  and a full picture when the person asks to look at one.
- Picture files are private (0700 folder, 0600 files, made new, never through a link), named
  by Okkutsu, and removed when the person removes the picture, when its session ends and when
  Okkutsu quits. What a run that was ended without warning left behind is removed at the next
  launch, and only that (D-040). A saved file is never read back by Okkutsu.
- The Stage has no part in any of this. Every `images.` message comes through the interface's
  bridge, which takes messages only from the main frame of `okkutsu://app`; a site in the Stage
  has no handler to call and no way to learn that a picture exists. The Stage takes no file
  drops, so a file dragged over the window cannot land on a site. Cut, copy and paste go to
  the Stage only when the keyboard is in it.

### The Launchpad's composer, tab names and the Stage's history (v0.3, D-055)

- **A typed first message.** What the person types in the Launchpad's composer starts the
  agent they picked, in the folder they picked, with those words as its first message.
  Nothing starts before return or the Start button, and Okkutsu adds no words. The host
  removes what cannot be typed (characters that are read but not seen, and control
  characters other than a line end and a tab) and keeps at most 32,000 characters. The words
  travel as a handoff does: in the new session's environment, as one argument to the agent,
  never in a command line a shell reads and never typed into a terminal (D-037). Words that
  begin with a dash are not passed, because the agent would read them as one of its
  options; the agent is started without them, and the interface says so.
- This gives the interface no reach it did not have. It already carries the person's keys to
  every terminal; what it can start an agent with here, it could type into that agent a
  moment later. A handoff's text is still only ever the host's, by its token.
- **Attached files are names.** The system's open panel gives the interface the paths the
  person chose: at most twelve, as text, and none that holds a character that is read but
  not seen. Okkutsu opens and reads none of them; the agent, which runs as the person, may.
- **A tab's name** is the person's own: one line of at most 40 characters that can be seen,
  drawn as text, kept with the saved layout on the Mac, and used in Okkutsu's own notices.
  No agent or program is told it.
- **Back, forward and reload** in the Stage act on the Stage's own history, through WebKit.
  They are counted as Okkutsu's loads, so a page that does not arrive is said. The address
  shown is still the host's reading of the page that has arrived (D-045); the page learns
  nothing new and gains no message to the host. Whether there is a page to go back or
  forward to reaches the interface as two yes-or-no values.

### Motion (v0.2.1, D-046)

Motion changes when things are drawn. It must not change when they can be used, or what can
reach what.

- **What is closed is closed at once.** A permission question, a handoff sheet, a menu: when
  it closes, it is taken out of the page in the same turn and put in a closed shadow tree
  that is inert and hidden from assistive technology, and only fades there. A key, a click, a
  script in the interface or VoiceOver cannot reach a button on its way out, so a late press
  never counts as an answer. Fading a panel in place was turned down for that reason.
- **What arrives works from its first frame**, at its final place. Nothing is drawn where a
  click would land on something else: the regions that tell a click on a control from a drag
  of the window are measured where controls come to stand, not where they are drawn while
  they arrive.
- **The Stage's view is not animated across the window.** It is a web view of remote content
  above the interface, and where it sits is part of what its review looked at. It only fades
  in where it lands; it is never moved or resized in steps, and one that leaves, or is
  covered for a panel, is gone at once by the same path as before.
- **Nothing remote takes part.** The motion is the bundled style sheet and scripts. No page
  in the Stage can start, stop or time it, and it reads nothing from the Stage.
- **Measuring.** `test.load` exists only in a self-test run. It reads how much processor time
  three processes have used: the app's own and the two of WebKit's that draw the interface,
  found by asking WebKit, and skipped where WebKit does not say. No other process is read,
  and nothing but numbers is kept.

### Orchestration (v0.3, ORCHESTRATION.md; D-047 to D-051)

A run puts several agents to work on one repository and brings their work back. Three things
are not trusted in it: what an agent wrote (a report, a file's name, a file's content, and
anything it left in the repository's settings), what a repository's own settings say, and,
for the limits, the interface's own bookkeeping. What is protected: the person's folder
(their uncommitted changes, untracked files and files git ignores), their branch and its
history, which provider their project's text goes to and how it is billed, and their say.

**What an agent wrote is data.**

- Two words are read from a report, `STATUS` and `VERDICT`, each with two accepted values.
  Nothing else in it is acted on, and no command, path, branch name or setting is ever taken
  from one. Anything unclear goes to the person.
- A report is read only from the file its own attempt was told to write: a name with twelve
  random hexadecimal digits in it, told nowhere but in that attempt's brief. A file named
  like a report that another agent wrote, or that lay there before, is not read, and is
  taken away before the work is committed. Only a plain file is read, never what a link
  points at, and no more than 64 KB.
- A report that is passed on is cut to size, filtered for secrets like any handoff, and
  quoted line by line whatever ends its lines (a carriage return, a line separator), so no
  line of it can stand as a heading of Okkutsu's own in the next brief.
- A report counts only for the session its task is working in.
- Where the person decides on what they read (a report, a review's findings, the changes
  before they are staged), characters that cannot be seen or that turn text around are
  written out by their numbers. The host writes file names out the same way.
- A review judges the changes and the measured test result. A task is done on evidence
  Okkutsu read itself, or on the person's word, which is then said as theirs.

**A brief is Okkutsu's text, and the person's to send.**

- The interface cannot hand over a text of its own. It names a brief by its token; the host
  builds the text, keeps it, and sends what the person was shown (D-034 and D-037, kept).
- The agent starts in its task's folder, whatever folder the interface names. A folder that
  is gone refuses the start: an agent is never started somewhere else instead.
- A brief is refused when its task has since gone to another agent, when its agent is not
  among those the person allowed, and when a limit would be passed.
- Every brief is shown before it is sent. "Do not ask again for this agent in this run" is
  offered only for an agent whose use is known to come out of a subscription: with an API
  key, or where the agent does not say, each brief is shown, and that cannot be switched off.
- No agent is ever put in another's place, and nothing changes how an agent bills.

**Git is asked to change only what is Okkutsu's.** One part of the host makes these calls
(`GitWork`), reviewed on its own.

- It writes to branches named `okkutsu/<run>/<task>` and to folders under its own place for
  working copies, and names every commit by its id. A tag or another name that reads like
  the branch changes nothing, and a working copy whose settings point git at another folder
  is not committed.
- It never runs `git merge`, pushes, fetches, resets, rebases or forces. Bringing work in is
  `git read-tree`, the step a checkout is made of, onto the commit the person was shown and
  with the tree they were shown. So no setting a merge obeys is read: nothing a repository
  or an agent wrote can stash the person's work away, start a program to check a signature,
  or turn the staging into a commit.
- It overwrites no file of the person's. Git itself refuses for changed and untracked files;
  for a file git ignores, which git would replace without a word, Okkutsu refuses first.
- It runs no program a repository names. Hooks are off for every call. A repository that
  names filter programs of its own gets no working copies and nothing is committed or staged
  there, because a file committed without its filter could go into git unprotected. One that
  names a merge program is not merged by Okkutsu. The person's own Git LFS stays on, but
  downloads nothing, and is switched off where the repository tells it to run other programs.
- It removes only a folder that git lists for this repository under Okkutsu's own place,
  never what a link points at, never by force, and after asking about files that are on no
  branch. A branch goes unasked only while its work is still in the person's folder.

**The limits are the host's own count.** Which agents may be started, how many at once and
how often a task: each is counted from what the host itself did (the briefs it kept, the
sessions it started), not from what the run says. They hold against a mistake in the
interface's rules and against anything an agent wrote. They are not a wall against the
interface: it is Okkutsu's own code, it is trusted to say when an agent has stopped, and
outside a run it can still have an agent started with a handoff the person approves.

**What is kept.** One file per project in Okkutsu's own folder, readable only by the person.
A working copy named in it is believed only under Okkutsu's place for them, on a branch of
Okkutsu's own, starting from a commit's id. A file that cannot be read is put aside, not
written over. The test command is the person's own line as they typed it; no agent's text
reaches it.

**The reviews.** The code was reviewed twice on its own at commit `50ddb21`, once for
security and once for correctness: 18 and 28 findings, 2 critical and 10 high among them.
The gravest: bringing work in by `git merge --squash` obeyed settings an agent can write into
the shared repository; a report file with a fixed name could be written by another agent, so
a builder could write its reviewer's verdict; an ignored file in the person's folder could be
overwritten; a repository's filter or Git LFS extension could be run or bypassed; a kept run
could take a session by its number alone. All are repaired (commits `348ee93`, `433c18d`),
each with a test: TESTING.md lists them under A-8.

## Independent reviews

Each part that crosses a boundary was reviewed before anyone used it, by a reviewer who had not
written it, and repaired before it was handed over. This is what each found, as recorded where
it was repaired. Where that record gives no severity, or does not list the findings one by one,
this says so rather than guess.

- **v0.1**, before v0.1.1: [AUDIT-V0.1.md](AUDIT-V0.1.md), "Findings". No critical finding.
- **Continuity: project context and handoffs** (v0.2; repaired in `2309a09`; D-033, D-034,
  D-035 and D-037 amended or new). Two high and fourteen medium findings. None let anything be
  sent before the person approved it. Which two were high is not recorded, and the repair
  records the findings by area rather than one by one:
  - A handoff was quoted into a command line that the person's login shell reads, with one
    quoting rule for every shell; fish reads a backslash inside single quotes, so a file name
    in a handoff was a path to a command. The text now waits in the new session's environment
    and reaches the agent as one argument (D-037).
  - The interface passed the approved text back to the host to start an agent with. The host
    now keeps it, names it by a token, and gives it once to the agent it was prepared for
    (D-034).
  - A part of the sent text could pass for another, or for the person's words. Each part now
    says where it comes from and whether the person changed it; names are on one line, odd
    file names quoted, an agent's words quoted line by line (D-034).
  - "Delivered" was said too easily. A switch now ends in one of six outcomes, each said in its
    own words (D-035).
  - Reading a repository (D-033): filter programs that only the repository names are now
    switched off for a read; a bare repository lying in a folder, and a top folder that does
    not hold the folder asked about, are refused; the network is off; and when git gives no
    answer, nothing is shown, offered or recorded under a guess.
  - The secret filter's rules were rewritten for Apple's pattern engine (no `\b`), unseen
    characters are dropped first, and text is filtered before it is shortened.
  - The record on disk: tolerant reading, an unreadable file moved aside, limits on every
    read, written whole with mode 0600 from the start and never through a link, a failed
    write said, and "forget everything" keeps the off switches.
- **Vision: pictures** (v0.2; repaired in `e6c8cbd`; D-038 and D-039 amended). No critical
  finding; one high, three medium and eight low. The repair commit records the high one only
  as "one serious defect" and lists the repairs in nine groups:
  - A picture that arrived late pulled the keyboard into a conversation's message box, out of
    another session or an open panel, so the next words and a Return could send a message the
    person was not looking at. The keyboard now stays where the person is (D-039).
  - The helper wrote the PNG and the host checked only its first bytes, so a helper taken over
    by a bad picture could hand bad bytes on to the interface. The helper now gives back
    pixels only and the host writes every file (D-038).
  - Looking at a saved picture read its file again; it is now shown from the bytes the host
    wrote, and a saved file is never read back.
  - "Attach an image" redraws for a terminal too; a file dropped on a terminal is still typed
    as its own path, and the strip says so.
  - "Received" needs the agent's own work on the turn; a message on its way when the agent
    stops is said to be unknown.
  - The clipboard is read only once a session takes a picture, and only kinds it lists; files
    count only when listed as files.
  - Limits apply before reading (waiting, kept per session, declared pixels); files are read
    from one opening, never a pipe; names with unseen characters are not typed.
  - The helper is let go after each picture, its page load has a deadline, and its data store
    is given a proxy that leads nowhere (the proxy's effect is still unverified on a Mac).
  - The Stage takes no file drops, and cut, copy and paste go to the Stage only when the
    keyboard is there.
- **The Stage: sites, profiles and windows** (v0.2; repaired in `928aaa3`; D-045). It found no
  way from a page to the terminal side and no mixing of profiles' stores. No severities were
  recorded. Found and repaired:
  - A page could make the Stage show another site's name over its own content, because
    WebKit names a load as soon as it starts. The Stage now names the page that has arrived.
  - A platform's name and controls also went to a page at its host over `http://` or on
    another port. Now only over https on the usual port; every other page is named by its
    address.
  - A web view that was let go had no delegate, so WebKit could hand an address it cannot load
    to macOS to open in another app. It now keeps one that refuses every load, window and
    capture.
  - Signing out left the open page open, able to write back what was being removed. The web
    view is now closed first.
  - A removed profile could be called removed while its emptied store was still on the Mac;
    the address the Stage showed could be opened again under another profile; a damaged
    `state.json` could stop the app or be written over. Each is repaired as D-045 says.
  - What a page reports is now cut to known fields, one line each, at most ten a second.
- **Motion** (v0.2.1; repaired in the commit that brought it in, `5fb0aed`; D-046). An
  independent review of the whole motion work, not of security alone; no severities were
  recorded. Found and repaired, each with a check: terminal text travelled with a pane whose
  corner moved (592 px with the Stage on the left) and faded with a new pane; a tab change
  counted as a layout change; the regions that tell a click from a window drag were measured
  while a tab was still growing; a conversation wrapped its text again on every frame of an
  eased layout (frames of up to 48 ms with 1,200 items); a menu near the window's edge was
  placed from its size while growing; and the Stage, shown within a moment of a panel
  closing, could be covered again.
- **Orchestration** (v0.3): two reviews at `50ddb21`, 18 and 28 findings, 2 critical and 10
  high; see "The reviews" under "Orchestration" above, and TESTING.md A-8 for the test of each.

## Known risks to watch

| Risk | Mitigation |
|---|---|
| A bug in the interface (e.g. rendering terminal output as HTML) would expose the PTY bridge to injected script | xterm.js renders to a canvas/DOM text, never `innerHTML` of output; CSP blocks inline and remote scripts; keep the interface free of `eval` and HTML injection |
| Terminal output containing OSC 8 hyperlinks or `file://` URLs | Open only `http(s)` links, in the person's browser, after a click |
| Clipboard escape sequences (OSC 52) writing the clipboard from a remote shell | Off by default; ask before allowing |
| A WebKit vulnerability in the Stage process | Separate process and data store; keep macOS updated; the Stage holds no secrets of Okkutsu's |
| Hook scripts are code that runs on agent events | None in v0.1: Okkutsu writes no agent configuration (D-017). If added later: a tiny, read-only sender, shown in a consent sheet, never executing data it receives |
| Unsigned / ad-hoc signed builds trigger Gatekeeper, and macOS asks about a protected folder (Downloads, Documents, Desktop) again for every new build | Document the steps (TESTING.md A-1); notarize when a Developer ID exists. The question is the person's alone to answer: nothing in the app or its tests answers it |
| A program floods output to exhaust memory | Reading is paced by what the terminal has drawn (D-023) |
| Output crafted to crash the renderer, replayed on every recovery | Replay is skipped after two crashes in 30 seconds; the app asks after four in a minute (D-022) |
| A different program installed under an agent's name (`claude`, `codex`, `grok`) is shown as that agent | Detection is by name on the login `PATH` in v0.1.1; v0.2 asks each program for its version before offering it |
| The Stage does not refuse `http://` pages or addresses on the local network | Same as a browser would; the Stage holds no Okkutsu secrets and cannot reach the bridge. Looked at again in v0.2 and kept: refusing them would break sites that pass through `http://` on the way to `https://`, and would protect nothing of Okkutsu's. Such a page never gets a platform's name or controls, and its label says `http://`. In practice a plain `http://` page does not load in the Stage at all: macOS's transport rule for the app refuses it before anything is sent, and Okkutsu sets no exception (read on the development Mac, 14 Dec 2026: the Stage stayed on the page before). The Stage then says that it opens https pages only; the self-test checks both. The sentence is Okkutsu's own (`Platforms.failure`): the site by its address, nothing of the system's or a page's wording |
| A "Continue with…" button in the Stage opens a sign-in window the person cannot tell from a real one | No window is opened at all (D-043). The person signs in on the page they can see, or in their browser |
| Changing Stage profile carries something of one account into the other | Another profile is another web view with another store; it opens a front page, not the address that was showing (which could hold a sign-in in progress). The interface's still picture of the old page is dropped |
| A damaged `state.json` makes Okkutsu remove website data, or stops the app | A profile's id is accepted only as "main" or a UUID that is neither Main's store nor a value WebKit refuses (given one of those, WebKit stops the app). The list of stores to remove never includes Main's store or the store of a profile on the list. A file that cannot be read at all is moved aside (`state.json.unreadable`), not written over. The worst a damaged file does is lose the names of profiles: their stores stay on the Mac until the person clears Stage website data. Someone who can edit the file on purpose can already delete the data itself |
| A profile's name carries markup, or characters that hide what it says | Names are 1 to 32 characters on one line with unseen and control characters dropped, and are shown as text |
| A site's player starts again after Okkutsu pauses it, so Smart Focus seems to have quieted media that still plays | Okkutsu's pause, mute and Smart Focus quieting are offered only where they were tested on a Mac. A unit test names the platforms that may be marked, so turning a flag on means changing that test and adding the record |
| A page starts a load to another site that never arrives, so the Stage would show that site's name over the page's own content | The name follows the page that has arrived. While a load the page started is on its way, the page still showing keeps its name (D-045) |
| A page at a platform's host, but over `http://` or on another port, gets the platform's name and controls | It gets neither: it is named by its address, with `http://` or the port in it |
| A page keeps running after its web view was let go (another profile, a sign-out) and opens another app through an address WebKit cannot load | The web view keeps a delegate that refuses every load but the empty page, every window and every capture. Without one, WebKit hands such an address to macOS |
| A page sends reports as fast as it can, or very long ones, to keep the interface busy | Reports are cut to known fields and one line each, and passed on at most ten times a second |
| A page that is left open while its profile is signed out writes its sign-in back | The Stage's web view is closed before the data is removed; the next one opens the site's front page |
| A page keeps its process busy so the still picture under a panel never arrives, and the page stays drawn over the panel | The picture is waited for 0.3 s; without it the Stage's place is empty while the panel is open |
| A page asks to share the screen | Okkutsu grants no capture: camera and microphone are refused, and it implements nothing that could grant the screen. A page in the Stage is not offered it in the first place: `navigator.mediaDevices` does not exist there (the self-test's recorded fact, read on the development Mac and in CI, 14 Dec 2026; it is looked at, not called) |
| A panel that is fading out is pressed, so a question is answered after it was closed | It is out of the page from the moment it closes, in a tree nothing can reach (D-046). The self-test closes a panel and checks, in the same turn, that the page no longer holds it and that the keyboard is back in the terminal; the browser checks do the same, and for the Stage's column |
| An animation delays a key reaching the terminal or the reply reaching the screen | Terminal text is never eased or faded and nothing behind it is in transition. The self-test types during an eased layout and during the same change as a cut, and compares the echo, on every run |
| The measuring code asks WebKit for process ids by names that are not part of its public interface | Only in a self-test run, asked for by name and skipped when WebKit does not answer; the app as people use it never runs it |
| A disk image built on a person's Mac names that person: the app's executable keeps the linker's map of its source and object files, by absolute paths under the builder's home folder | Found in the disk image of 0.3.0 built on the development Mac; nothing is published. Before a disk image goes to anyone else, build it where the path names nobody (CI) or strip that map before signing (`strip -S`), and search the image for a home path again |
| CI actions are named by version tag, not commit hash | First-party actions only, read-only token, no secrets (D-025); pin before a public release |
| In Native Mode a handoff is the agent's command-line argument (and, until the agent starts, in the session's environment), visible to the same user's other programs while the agent runs | It holds only what the person approved, with secrets filtered. Unified Mode sends it over the agent's own pipe instead |
| A login shell Okkutsu does not know how to write a command line for | Only zsh, bash, sh, dash, ksh and fish get a first message; with any other, a Native Mode handoff is not offered (D-037) |
| An agent treats `@path` inside a first message as "attach this file" | Not yet checked on a Mac for Claude Code, Codex and Grok Build, and the acceptance runs do not check it: it is still to try by hand. The text names files only as git prints them and says file names are data; the agent runs as the person and could read the file anyway |
| A git older than 2.31 does not take settings from the environment, so a repository's filter program would run | The reader checks that git took the settings and reads nothing if it did not |
| The secret filter misses a secret of an unknown shape | The person reads the whole text before it is sent, and can edit or switch off any part |
| An agent's reply or plan, or a file's name, carries text meant to steer the next agent (prompt injection across a handoff) | Such parts are marked "said by an agent earlier; nobody checked it" on the sheet and in the sent text, are quoted or written on one line so they cannot pass for a part of their own, can be switched off, and the opening and closing tell the new agent that they are data and to trust the repository over the note. This lowers the risk; it cannot remove it |
| Agents run as the person, with the person's files and network | Okkutsu does not sandbox an agent: that is the agent's own job and its provider's. Okkutsu never answers an agent's permission request (D-029) |
| The acceptance runs press an agent's answers in the person's place | Only the two acceptance runs do (`scripts/acceptance.sh`, D-044), in code reached only with `--selftest` and a flag of their own, in a throwaway repository they make. What they may allow is one rule with unit tests: files inside the agent's folder, once, and never a command, a web page, deleting or moving, which are refused with the agent's own answer. Every answer is listed in the results. They are run only on the owner's word |
| A file git ignores changes during a switch and is not noticed | Said in CONTINUITY.md; the comparison covers what git reports as changed |
| A malformed picture attacks the decoder | It is decoded only in the picture helper, a WebKit process with no bridge, no files and no data of Okkutsu's (D-038). Only pixels come back from it, and the host writes every file that is used, so a helper that was taken over cannot pass a bad file on to the interface or an agent. It would still sit in WebKit's sandbox beside WebKit's network process, holding the picture it was given, until the giving is done: keep macOS updated |
| A helper that was taken over sends the picture it holds somewhere | Its page may load nothing and every navigation is refused, but that policy is kept by the helper's own process. Its data store is also given a proxy that leads nowhere, applied by WebKit's network process; the effect of that is unverified until tried on a Mac |
| A picture carries hidden notes (location, device, a thumbnail of the uncropped original) | Only pixels come back from the helper, so nothing else goes on. Not so for a file dropped on a terminal: its own path is typed and the agent reads the original; the strip says so, and "Attach an image" gives a redrawn copy instead |
| A small file that claims to be an enormous picture, to use up memory | PNG, JPEG and GIF headers are read first and anything over 100 million pixels is refused. Other kinds are left to the helper, whose process is the one that suffers; it is given 30 seconds |
| A picture saved for a terminal can be read by the person's other programs while it exists | It holds only what the person chose to give an agent. It is removed with the picture, the session or the run |
| An agent given a path has read the picture before the person removes it | Removing takes the file away, not what was read. The strip says only that the file was removed |
| A file's name is made to type something into the terminal when dropped | Every character a shell of the sh family or fish could read is escaped (as Terminal does); names with control characters, or with characters that are read but not seen, are left out and the person is told. A shell with other rules (PowerShell, nushell) reads such a line its own way, as it would in Terminal |
| A picture in a browser is copied together with its address, and the address was what the person meant to paste | In a session the picture is taken. The rule is narrow (no text, or text that is exactly the picture's address). Still to check by hand with Safari and Chrome (TESTING.md A-4): the acceptance runs use a pasteboard of their own |
| A web page offers a link to a file on the Mac; the person copies it and pastes | It is pasted as the text it is. Files count as files only when the clipboard lists them as files, as the Finder does |
| A file meant for a terminal is dropped on the Stage beside it | The Stage takes no file drops |
| The keyboard is in the Stage and the person pastes | The paste goes to the Stage's page, as in a browser, and not into a terminal. Until v0.2 it went to the session in front. Not checked automatically: to try on the Mac |
| An agent in a terminal treats a pasted path differently than its documents say | The strip never claims the agent took it; the agent's own `[Image #N]` mark is the confirmation. Per agent: PROVIDERS.md, to verify on the Mac |
| Agents of one run share the repository: its branches, its settings and its object store are reachable from every working copy, and an agent runs as the person | A working copy keeps agents out of each other's files by default, not by force. Okkutsu's own calls read no setting an agent could plant to run something (hooks off, no merge, filters and merge programs looked for on every call). What the person later runs themselves in their folder (`git commit`, with whatever hooks are there) is outside that. Nothing reaches their folder without the changes being shown first |
| An agent that misbehaves on purpose and is still open learns another attempt's report name (in Native Mode a brief is on the agent's command line, which the same user's programs can read) and writes that report | A verdict so forged can end a review early. It cannot bring work in: the person is shown the changes themselves before anything is staged, and the tests' exit status is measured by Okkutsu. An earlier attempt's own session is closed before the next starts |
| A file appears in the person's folder, where the staged changes add one, between Okkutsu's look and git's write | Git refuses for an untracked file. For one that git ignores a moment's gap remains |
| The person's own global git settings start some other program on a repository's say-so | Not known to Okkutsu beyond Git LFS. Okkutsu's calls keep hooks, the file-system monitor and the network off |
| A read-only task changes files anyway | Okkutsu cannot stop an agent writing. It compares the folder afterwards and says what changed; in the project's own folder it cannot say who changed it |
| A cost limit is taken for a spending cap | It counts only what a conversation's agent reports about itself, and the panel says so beside the field. An agent in its own terminal reports nothing |
| A git older than 2.38 cannot work out a merge without touching a folder | Bringing in is then not offered; the panel says why and gives the line to run by hand |
| What the person types in the Launchpad's composer is on the agent's command line (Native Mode), which the same user's programs can read, and an agent may read `@path` in it as "attach this file" | As with a handoff's text (D-037). They are the person's own words and the files they named themselves; the agent runs as the person. Not yet tried with a real agent on a Mac |

## Checked on every self-test run

From the Stage page's own world, where a site's scripts run: no `okkutsu` or `stage` message
handler is visible, Okkutsu's `__okk` controls are not defined, and `okkutsu://app/` cannot be
fetched (TESTING.md, A-2). Bridge messages from anywhere but the interface's main frame are
refused and counted (`rejected_messages`). The Stage page asking for the microphone is refused.
A paste containing an end-of-paste marker reaches the program as one paste. Since v0.2: bytes
that only claim to be a picture are refused; a picture pasted into a terminal arrives there as
a path and never as bytes; its file is a real picture, private (0700 / 0600), and gone when
removed or when its session closes; a picture waiting for a conversation is in memory, not in
a file, and its bytes are no longer held after it is sent (a small preview stays with the
message); "received" appears only after the stand-in agent
took the message, and a refused message says "Not sent." A picture too heavy to send comes
back smaller, as a JPEG the host wrote; no more than eight wait at a time; a picture chosen
for a terminal is a private copy, and a dropped one is said to be the file itself. The Stage's
profiles: a second profile does not see what the first one stored, each still has its own after
changing back and forth, a removed profile's store is no longer among WebKit's, and Main is
untouched by it. A window a page asks for is not opened, and the Stage says so. Since v0.2.1:
a panel that was closed is out of the page in the same turn, with the keyboard back in the
terminal, and is gone altogether once its fade is over. Since v0.3, with a stand-in agent in
a throwaway repository: no agent is started by a run before the person allows it, and the
host refuses one that is taken off the list; a brief cannot be waved through where billing is
not known; a file named like another task's report is neither read nor kept; the host
refuses a third agent beyond a limit of two and a start beyond a task's attempts, asked as a
mistaken interface would ask; the person's folder is unchanged while agents work and after
they finish; changes are shown before they are staged, arrive staged beside the person's own
with no commit, no stash and no merge note; files git ignores are asked about before a
working copy's folder goes, and a branch whose work is nowhere else is named before it goes.

## Reporting

Until a security contact exists, report privately to the repository owner rather than in a public
issue.
