# Changelog

What changed in each version, in plain words. Engineering detail is in DECISIONS.md and, for
v0.1.1, AUDIT-V0.1.md.

## 0.3.0, polished — 19 December 2026 (not yet released)

Still 0.3.0: nothing had been released, and the owner asked for this version to be made
ready to release rather than built on. What changed since 14 December:

**A new look.** The owner asked for the feel of ontivum.com in place of the grey one, and
the whole interface was redrawn in that language (DESIGN.md section 21, D-053): one typeface
(Hanken Grotesk), big plain headlines, hairlines instead of boxes, words instead of icons, no
shadows or rounded corners, and one blue that only ever marks what is live, chosen or
waiting on you. Light and dark are the same page with ink and paper changed over. The
terminal themes are Paper and Ink, with Midnight and Graphite to choose.

**New**

- **A Launchpad that does things.** A composer ("Ask anything, or describe a task"): write
  what you want, pick the agent and the folder, attach files by name, press return, and the
  agent starts with your words (D-055). A board of your sessions, the ones that need you
  first, with filters for Needs you, Open and Stopped; return goes to the first. Recent
  projects with their keys, and a rail of the agents on this Mac that shows which are at
  work.
- **The Stage reads like a browser.** Back, forward and reload, and an address you can read
  and type into, above every page.
- **Go to the session that needs you** has a key: `⇧⌘U`.
- **Rename a tab.** Double-click it, or Rename session (`⇧⌘I`). The name is yours: it is kept
  with the session and told to no agent.
- **Shift-return in an agent's terminal** starts a new line in your message instead of
  sending it. A shell still gets a plain return.

**Fixed**

- **The black block behind the cursor and an agent's placeholder text** (D-054). The
  terminal engine was told its background was transparent black, and drew that behind every
  dim or inverse character. It is now told the sheet's real colour.
- Programs that ask the terminal for its background colour are told the theme's, not black.
- On a site that changes page without loading one, the Stage's address and its back and
  forward follow a press at once instead of up to a second later.
- A session that macOS refuses to start for a moment is asked for again before Okkutsu
  says it could not start.

**Not verified yet.** All of this was checked in Chromium with a stand-in host (339 interface
checks) and by unit tests, and it builds and passes in CI on macOS, where the app's own
self-test also goes through the composer and the Stage's back, forward and reload (323
checks). It builds on the development Mac and is installed there for the owner to try; its
self-test has not run on that Mac yet. Shift-return, a typed first message to a real agent,
the Stage's back button on a real site, pasting a screenshot and dragging a file from the
Finder need a person at that Mac. RELEASE-READINESS.md has the list.

## 0.3.0 — 14 December 2026 (Orchestration, not yet released)

What 0.3.0 gives you: everything of 0.2 Unification and 0.2.1 Orbital Motion (their sections
below; neither was built as a number of its own, D-052), and Orchestration: several agents on
one project, each given a task by you, each in a working copy of its own.

All three passed their gates on the development Mac, the agents signed in with the owner's
own plans: 0.2's acceptance run with Grok Build and Claude Code, 62 of 62 checks; 0.2.1's
working arc measured again, 3.1 % of a core in all; and a run of two tasks in which Claude
Code built, Okkutsu ran the tests, Grok Build reviewed and the work was staged, 26 of 26. The
disk image is `Okkutsu-0.3.0.dmg`, signed ad hoc and not notarized, so its first launch needs
the steps in TESTING.md A-1. Nothing is merged or released until the owner says so.
ORCHESTRATION.md says how it works, RELEASE-READINESS.md what is verified and what is open.

**New**

- **Agents, in the bar.** One control says how many agents are working and how many need you.
  It opens the run for the project in front.
- **A run is a list of tasks you write.** Each has an objective, what it must do, how to tell
  it is done, what it starts after, and an agent with its model and level. Start from one
  task, or from "Plan, build, test, review" and edit it. Okkutsu picks no agent and writes no
  task for you.
- **A working copy for each piece of work.** A task that may change files gets a git worktree
  on a branch of its own, outside your project's folder. Your folder, your branch, your
  uncommitted changes and your untracked files are not touched. Several agents can work at
  the same time without meeting.
- **A brief you read first.** Each agent starts from a note Okkutsu builds: your task, where
  it works, what git says the tasks before it changed, how the tests ended, and, marked as
  unchecked, what the earlier agents said. You read it and press Send.
- **Done means checked.** When an agent says it has finished, Okkutsu asks git what changed
  and, if you asked for it, runs your test command in a tab you can watch. Failing tests send
  the work back with the result. A review task judges the changes and can send them back.
  Both loops stop at the number of attempts you set.
- **You decide when it is unclear.** An agent that stops without a report, says it is
  blocked, or gives no clear verdict waits for you: try again with a note, give the task to
  another agent, call it done, or give the review's verdict yourself.
- **Changes are shown before they come in.** For each working copy: the files, the changes
  line by line, and whether they fit your branch as it is now. "Stage in my folder" brings
  them in staged. Nothing is committed for you, and a conflict is named, never resolved.
- **Cleaning up asks first.** A working copy's folder is removed only once its work is on
  its branch, and files git ignores are counted and asked about. A branch whose work is not
  in your folder is named before it goes.
- **Limits.** Which agents a run may start (none until you say), how many work at once, how
  often a task is tried, and a reported cost at which scheduling pauses. The first three are
  counted by the app itself, not by the panel.
- **Without git** a run works one agent at a time in the folder itself, and says what it
  cannot do there.

**Changed**

- In the Switch, Grok Build's Stop in a conversation now says "partly": Stop asks Grok Build
  to end the turn, and no run has tried that with the real program yet.

**What it never does**

- Answer an agent's question, or type into one.
- Start an agent you did not allow, or put one agent in another's place.
- Change how an agent bills, or fall back to an API key.
- Commit to your branch, merge, push, or run a program your repository names.
- Call work correct because an agent said so.

**Fixed before release**

- Two independent reviews, one for security and one for correctness, before anyone used it.
  The gravest of what they found: bringing work in used `git merge`, which obeys settings an
  agent could have written; a report could be written by the wrong agent; a file git ignores
  in your folder could be overwritten; a repository's filter programs were not accounted
  for. All repaired, each with a test (TESTING.md, A-8).
- A second working copy was refused when the place for working copies was named through
  `/private`, as `/tmp` and `/var` are on a Mac. The check failed closed, so nothing went
  anywhere it should not, and a person's own working copies, under `~/.okkutsu/worktrees`,
  were never affected. Found on the development Mac in the last round before release and
  repaired, with a test (`0ca4dca`); the app installed from the disk image then made both
  copies in such a place.

**Known issues**

- Not notarized: macOS warns at the first launch, and asks with every new build whether
  Okkutsu may read a protected folder (Downloads, Documents, Desktop) when a project is in one.
- A disk image built on someone's Mac carries that Mac's build paths, and so the account's
  name, inside the app (the linker's map of its source files). Build a disk image to share on
  CI, or strip that map, before publishing it (RELEASE-READINESS.md, "Known limits").
- Shown with the real agents once each, not many times: the two runs above. Not yet shown with
  a real agent: a repair loop, two agents at work at once, Codex in a run, Stop in a Grok
  Build conversation. In the Stage only YouTube's watch page has controls, and nothing was
  tried signed in. The whole list is in RELEASE-READINESS.md ("Known limits", "Not verified
  yet").

**For developers**

- `app/web/js/orchmodel.js` holds the rules of a run as plain functions; `orchestration.js`
  is the panel. `OrchestrationHost.swift` is the host's part; `GitWork.swift` is the only
  code that asks git to change anything.
- The self-test runs two whole runs with the stand-in agent and the real git on every push.
- `scripts/acceptance.sh run` is the gate with the real agents (TESTING.md A-9): Claude Code
  builds in a working copy, Okkutsu runs the tests, Grok Build reviews, the work is staged.
  It runs on a Mac when the owner says so. Run once: 26 of 26 (RELEASE-READINESS.md).
- What the acceptance runs may answer is now one tested rule: a request for a command, a web
  page, deleting or moving is refused with the agent's own answer, and a request about files
  is allowed once only when the files are inside the agent's folder (D-044, amended). Before,
  a command that named one of the repository's files would have been allowed.
- The acceptance run of 0.2 waits for the project panel's list before it looks for "Return
  to it" (it looked after a fixed 300 ms and found nothing), sends the agent a picture with
  every pixel the display has, as a screenshot is, and says whether the code in it was read
  letter for letter or with one character taken for another (D-044, amended). The self-test
  checks such a picture on every run.
- Decisions D-047 to D-052; D-033 and D-044 amended.

## 0.2.1 — 14 December 2026 (Orbital Motion, in 0.3.0)

Motion only: nothing was redesigned and nothing new was added to do. Built, tested and
measured on macOS, and its gate passed on the development Mac. It ships inside 0.3.0, never
as a number of its own (D-052). RELEASE-READINESS.md has the numbers and what is still open.
The rules are DESIGN.md 12; the reasons are D-046.

**New**

- **An orbit that answers.** The Launchpad's rings are a little alive: each is slightly out of
  round, each dash keeps its own pace, faster when nearer. Dashes give way to the pointer and
  close in again when it rests. They gather at the agent you point at or reach with the
  keyboard, and choosing an agent sends a ripple across them. Left alone the orbit is as calm,
  and costs as little, as before.
- **Things arrive and leave.** The palette, menus, Settings and the Switch arrive with a short
  rise and fade out when closed. A new tab arrives; the tab you bring to the front crosses to
  its fill. Another project's name and tabs come in together. An agent's glyph lands when its
  state turns, and a handoff's steps land as each is done.
- **Layout that eases.** Showing, hiding, docking or floating the Stage, changing its shape or
  side, and opening or closing a split ease over a quarter of a second. Terminal text does not
  travel or fade while they do: only the far edge of a pane moves, and a new pane is uncovered
  from its corner.
- **Launchpad to workspace.** The Launchpad opens out and fades above a workspace that is
  already there and already taking your keys. Opening a project is not slower by a frame.
- **Appearance.** Light to dark and back crosses over in the window's own colours. The
  terminal's colours change at once.

**Changed**

- Nothing waits for an animation. What arrives can be used from its first frame. What you
  close is out of reach of keys, pointer and VoiceOver at that moment, and only then fades.
- Reduced motion, from the system or from Settings, turns all of it into cuts or cross-fades of
  120 ms at most; the orbit is the approved still picture and answers nothing.
- In Low Power Mode the orbit keeps to ten drawings a second and answers nothing.
- The working arc carries its turn on when a tab is drawn again, instead of starting over.
- The orbit is drawn on a canvas the size of the orbit, about two fifths of the window, not
  the size of the window.
- The working arc on a tab is turned by the compositor instead of being painted again on
  every frame. Measured before the change: a sixth of a processor core for as long as an
  agent worked, since v0.1. Measured after it, on the same Mac: 3.1 % in all, what one idle
  shell costs.

**Fixed before release**

- From the independent review of the motion, before anyone used it: terminal text travelled
  with a pane whose corner moved, and faded with a new pane; a tab change counted as a layout
  change; the regions that tell a click from a window drag were measured while a tab was still
  growing; a conversation wrapped its text again on every frame of an eased layout; a menu
  near the window's edge was placed from its size while growing; and the Stage, shown within
  a moment of a panel closing, could be covered again. All repaired, each with a check.

**For developers**

- `app/web/js/motion.js`, about a hundred lines, is the whole of it besides CSS keyframes and
  the orbit's canvas code. No animation library.
- The self-test measures it on every run: how often the orbit is drawn left alone and while it
  answers, the gaps between the display's frames, what the app's three processes use in each
  state (`test.load`), and the echo of keys typed while the layout eases against the same
  change as a cut (TESTING.md A-2, "Motion").
- 207 Swift tests, 76 interface tests and 235 browser checks.

## 0.2.0 — 14 December 2026 (Unification, in 0.3.0)

Built and passing on macOS in CI with a stand-in agent, and on the development Mac. Its
acceptance run there with the real Grok Build and Claude Code passed whole at the fourth try,
62 of 62 checks: the Switch, a real task, the handoff, a picture, returning to a closed
conversation, Smart Focus notices from both agents, and two failures on purpose recovered
from. It ships inside 0.3.0, never as a number of its own (D-052). Not yet tried with a
screenshot from the real clipboard or signed in on real sites. RELEASE-READINESS.md says
exactly what was checked where.

**New**

- **The Switch.** One place to choose the agent, its model and how hard it thinks, before a
  session starts. It shows what the agent installed on this Mac says it offers and nothing
  else: a control an agent does not have is not there, and a choice that needs a new session
  says so.
- **Two ways to run an agent.** Native Mode is the agent's own interface in a terminal, exactly
  as before, started with your choice where the agent has flags for it. Unified Mode is a
  conversation view of Okkutsu's own, over the agent's published protocol: messages, the
  agent's plan, what its tools did, and its permission questions, which only you answer.
  Unified Mode is offered for Grok Build. Claude Code and Codex stay in Native Mode, because
  that is what their makers allow with your own sign-in (PROVIDERS.md).
- **Sign-in and billing, said plainly.** For each agent: whether it is signed in, and whether
  it will bill a subscription or an API key. An API key in the environment is labelled, never
  used silently. Okkutsu holds no sign-in of yours.
- **Project context that belongs to the project.** Your notes and tasks, which agent sessions
  worked in the folder, and every handoff you approved, kept on this Mac per project. You can
  read, edit, clear, export and switch it off.
- **Moving a task to another agent.** A handoff note is built from that context and from what
  git reports, with anything shaped like a secret taken out. You read the whole text, edit it
  or switch parts off, and only then is it given to the next agent. The first agent's session
  is left as it was, and Okkutsu tells you if files changed during the switch.
- **Pictures in a prompt.** Paste a screenshot with Command-V, drop a file from the Finder, or
  choose one. In a conversation it goes as an image with your message and is marked received
  only when the agent took it. In a terminal it becomes a private file and its path is pasted;
  picture data is never typed into a terminal. Previews, a closer look, and removal. An agent
  that takes no images says so before you send.
- **More in the Stage.** YouTube Shorts, Instagram, TikTok, Twitch, X, Reddit and Spotify
  open beside YouTube and Instagram Reels. Profiles keep separate sign-ins, so two accounts
  of one site can both stay signed in.

**Changed**

- Pause and mute from Okkutsu, and Smart Focus quieting, appear only on a site where they were
  tested on a Mac (so far: YouTube). Elsewhere the Stage says to use the site's own controls,
  and Smart Focus notifies without touching the media.
- A site's button that wants a window of its own (many "Continue with…" sign-ins) used to do
  nothing. The Stage now says what happened and offers the site's own form or your browser.
- "Open in your browser" pauses the Stage's copy and says that what plays in the browser is
  outside Okkutsu. It is offered only where there is a web page to open.
- The Stage names a site by the page that has actually arrived, and by its address, never by
  words the page chose. A site that is not on the list is shown by its address, and one that
  did not come over https says so. The floating Stage's bar shows the site and the profile
  before the title.
- Signing a profile out closes the page that was open and brings up the site's front page,
  signed out, instead of loading the same page again.
- When an address you asked the Stage to open does not load, the Stage says so and why:
  not found, no answer, no internet, a connection that could not be trusted, or an address
  that is not https (the Stage opens secure pages only). Before, nothing happened.
- A floating Stage now says in the main window what the docked one says beside the page: that
  a page asked for a window and got none, that a sign-in was refused, that the page is also
  open in your browser.
- With the keyboard in the Stage, Paste and the rest of the Edit menu go to the site's page,
  not to a terminal. A file dragged over the Stage is not handed to the site.
- Agents are told apart by asking the program what it is, not by its name alone.

**Fixed before release**

- From the Stage's security review, before anyone used it (D-045): a page could make the
  Stage show another site's name while still showing its own content; a page that was still
  running after a change of profile had nothing refusing its loads; signing out left the open
  page open; a removed profile could be called removed while its emptied store was still on
  the Mac; the address the Stage was showing could be opened again under another profile; and
  a damaged settings file could stop the app or be written over. All repaired.
- In a conversation that said an agent "needs you to sign in", the "Try again" button did
  nothing. It now starts the agent again, with the model and level first chosen. Found while
  writing the acceptance run; the self-test checks it with the stand-in agent.
- Returning to a Grok Build conversation within a few seconds of closing it started a new
  conversation in its place: Grok Build will not reopen one while the process that had it is
  still ending. Okkutsu now asks again for up to ten seconds first. Found by the acceptance
  run with the real Grok Build; its fourth try returned to such a conversation with the real
  program, loaded from Grok Build's own record.

**For developers**

- 206 Swift tests, 71 interface tests and 193 browser checks, all in CI on every push. A
  stand-in agent (`app/Tests/fixtures/fake-acp-agent.mjs`) speaks the agent protocol in tests.
- Continuity, Vision and the Stage each had an independent security review; what they found
  is repaired and recorded in DECISIONS.md and SECURITY.md.
- A test that looked for a stand-in named `codex` failed on any Mac that has the real Codex
  (a login shell puts the system's folders first). Its stand-in has a name of its own now.
- `scripts/acceptance.sh` runs the v0.2 gate with the real agents signed in on a Mac, in a
  throwaway repository (TESTING.md A-7, D-044).
- New documents: PROVIDERS.md, CONTINUITY.md, CURRENT_STATE.md.

## 0.1.1 — 13 December 2026 (stabilization, not yet released)

Nothing new to look at. v0.1 was audited and made dependable before v0.2 builds on it.

**Fixed**

- Agents and shells keep running if the part of the app that draws the window crashes. The
  window comes back with every session where it was; before, all of them were ended.
- A program that prints without stopping (`yes`, a runaway log) can no longer use up memory.
  Okkutsu reads only as fast as it can draw, and Control-C still works at once.
- The Launchpad no longer keeps a processor core busy while it sits idle. Same picture, drawn a
  cheaper way.
- Pasted text cannot smuggle typed commands into a program that expects a paste.
- The last lines a command prints before it exits are no longer sometimes lost.
- A closed tab always gives its terminal back to the system. A shell that ignores being closed
  is ended after two seconds, so no tab can get stuck.
- The Stage refuses the microphone and camera outright, and stops reloading a page that keeps
  crashing.
- Over-long status messages from a program are skipped whole, not cut short and trusted.

**Added**

- Grok Build is recognised next to Claude Code, Codex and OpenCode (started from the New session
  menu and the Launchpad when it is installed).
- VoiceOver can read terminal contents (turned on only while VoiceOver is running). Not yet
  checked by a person using VoiceOver.

**For developers**

- Every push is built and tested on macOS by CI, including a run that crashes the interface on
  purpose. `scripts/selftest.sh` runs the self-test and says what passed.
- The interface can be driven in a browser with a stand-in host (`npm run check`).
- Web packages install from the lock file; the self-test clip is in the repository, so `ffmpeg`
  is no longer needed.

## 0.1.0 — 13 December 2026 (Foundation, not released)

The first working app: real terminals in tabs and splits, the Launchpad, workspaces that come
back on launch, the Stage (docked and floating) for media, Smart Focus quieting media when an
agent needs you, the command palette, Settings, light and dark appearance, and the sleeping-cat
logo. See PRODUCT.md.
