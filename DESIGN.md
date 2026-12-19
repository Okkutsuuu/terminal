# Okkutsu Terminal design: Zero Gravity

Status: **approved** by the product owner on 13 December 2026 as the v0.1 design direction, with
the targeted refinements and answers to section 18 recorded in [PRODUCT.md](PRODUCT.md). Changes
only for verified technical limits, logged in [DECISIONS.md](DECISIONS.md). Scope: version 0.1.
Written 13 December 2026.

**Since 19 December 2026 the look is the one in [section 21](#21-the-look-since-19-december-2026)**,
by the owner's direction (D-053): type, colour, shape, depth and the drawing of every component
are section 21's, and where sections 5 to 7 and 9 to 11 say otherwise they are history. What
the interface does (section 8), how it moves (section 12, with the changes section 21 names),
window sizes, accessibility, words and release boundaries stand as written.

This document replaces the visual direction of the three earlier approach boards. It keeps the
functional idea of the third one (a Stage that docks, floats and hides) and changes how
everything looks and behaves around it. Nothing in the production interface has been changed.

Contents

1. [What to look at](#1-what-to-look-at)
2. [What exists today](#2-what-exists-today)
3. [References: what was taken and what was left](#3-references-what-was-taken-and-what-was-left)
4. [Principles](#4-principles)
5. [What is gone, and what replaces it](#5-what-is-gone-and-what-replaces-it)
6. [Layout](#6-layout)
7. [Components](#7-components)
8. [Behaviour](#8-behaviour)
9. [Typography](#9-typography)
10. [Colour and appearance tokens](#10-colour-and-appearance-tokens)
11. [Space, shape and depth](#11-space-shape-and-depth)
12. [Motion](#12-motion)
13. [Window sizes](#13-window-sizes)
14. [Accessibility](#14-accessibility)
15. [Words](#15-words)
16. [Branding](#16-branding)
17. [Release boundaries](#17-release-boundaries)
18. [Not verified, and decisions needed](#18-not-verified-and-decisions-needed)
19. [How the prototypes were checked](#19-how-the-prototypes-were-checked)
20. [Sources](#20-sources)
21. [The look since 19 December 2026](#21-the-look-since-19-december-2026)

## 1. What to look at

| Where | What |
|---|---|
| `design/previews/` | 21 screenshots at 2×: ten screens in light and dark, plus one Foundations sheet |
| `design/prototype/pages/index.html` | The same screens as live pages. Open it in a browser. Motion runs there |
| `design/prototype/*.js` | The source of the prototypes. One description produces both appearances |

The prototypes are pictures of the design drawn in HTML. The terminal text is typeset to look
like real agent sessions, the video stills are original drawings, and no control does anything.
They exist so the design can be judged. They are not production code, and nothing in them is a
claim that a feature works.

### The required screens

Launchpad and recent projects

<p>
<img src="design/previews/Launchpad-Light.png" width="49%" alt="Launchpad, light">
<img src="design/previews/Launchpad-Dark.png" width="49%" alt="Launchpad, dark">
</p>

Terminal-only workspace

<p>
<img src="design/previews/Terminal-Light.png" width="49%" alt="Terminal only, light">
<img src="design/previews/Terminal-Dark.png" width="49%" alt="Terminal only, dark">
</p>

Workspace with a landscape video on the Stage

<p>
<img src="design/previews/Stage-Landscape-Light.png" width="49%" alt="Stage with a landscape video, light">
<img src="design/previews/Stage-Landscape-Dark.png" width="49%" alt="Stage with a landscape video, dark">
</p>

Workspace with a vertical short-form video on the Stage

<p>
<img src="design/previews/Stage-Vertical-Light.png" width="49%" alt="Stage with a vertical video, light">
<img src="design/previews/Stage-Vertical-Dark.png" width="49%" alt="Stage with a vertical video, dark">
</p>

Multiple terminal sessions

<p>
<img src="design/previews/Sessions-Light.png" width="49%" alt="Two sessions side by side, light">
<img src="design/previews/Sessions-Dark.png" width="49%" alt="Two sessions side by side, dark">
</p>

Smart Focus notification

<p>
<img src="design/previews/Smart-Focus-Light.png" width="49%" alt="Smart Focus notice, light">
<img src="design/previews/Smart-Focus-Dark.png" width="49%" alt="Smart Focus notice, dark">
</p>

Settings and appearance preferences

<p>
<img src="design/previews/Settings-Light.png" width="49%" alt="Settings, appearance, light">
<img src="design/previews/Settings-Dark.png" width="49%" alt="Settings, appearance, dark">
</p>

Command palette

<p>
<img src="design/previews/Palette-Light.png" width="49%" alt="Command palette, light">
<img src="design/previews/Palette-Dark.png" width="49%" alt="Command palette, dark">
</p>

### Three more

The Stage floating above the terminal, the same workspace in a 1024 by 680 window, and the
foundations of the system on one sheet.

<p>
<img src="design/previews/Stage-Floating-Light.png" width="49%" alt="Floating Stage, light">
<img src="design/previews/Stage-Floating-Dark.png" width="49%" alt="Floating Stage, dark">
</p>
<p>
<img src="design/previews/Compact-Light.png" width="49%" alt="Compact window, light">
<img src="design/previews/Compact-Dark.png" width="49%" alt="Compact window, dark">
</p>
<p>
<img src="design/previews/Foundations.png" width="99%" alt="Foundations: colour, type, presence, controls and radii in both appearances">
</p>

### Rebuilding them

The generator has no dependencies. The screenshot step needs Playwright with a Chromium it can
launch.

```bash
cd design/prototype
```

```bash
node gen.js pages
```

```bash
node contrast.js
```

```bash
node shot.js pages ../previews 2
```

`node gen.js <dir> --canvas` writes the same screens as artboards for the design canvas used
during review, and `node lint.js <dir>` checks those artboards.

## 2. What exists today

The assignment begins with inspecting the existing implementation and identifying what already
works. This repository had no commits, no branches and no files when this work was done. There
is no implementation here to inspect, so nothing can be reported as working.

Two consequences:

- Every behaviour below is a proposal. None of it has been built or tested.
- The engineering facts this design leans on (which sites refuse sign-in inside an embedded web
  view, which events agents expose, what a floating window can do) come from documentation, not
  from tests on the development Mac. Section 18 lists them.

If version 0.1 code exists somewhere else, it needs to reach this repository before the design
can be reconciled with it. The redesign is a presentation change. It does not ask for the
terminal engine, the media engine, authentication or any native integration to be rewritten.

## 3. References: what was taken and what was left

### Google Antigravity

The site was inspected in a browser and measured. It is a reference for atmosphere, not a
template.

| Observed on antigravity.google | Taken | Left behind |
|---|---|---|
| One sans family, Google Sans Flex. Headings near weight 450, display line height close to 1.0, tracking near minus 2 percent | One sans family with a medium-weight display line set tight: Geist 500, 56 on 58, minus 3.5 percent | Google's typeface |
| Ink `#121317` on white, a single blue `#3279F9`, tonal blue-grey fills near 9 percent | Near-black ink in place of pure black. Tonal fills in place of outlines | The blue. Okkutsu's signal colour is a quiet indigo, and attention is shown with ink |
| Pills for every control, 36 px corners on media cards | Pills for actions, rounded media | The very soft 36 px corner. A tool should feel more exact: 16 on media, 14 on terminal sheets |
| Almost flat. Three shadows on the whole page | Three levels of depth and no more | |
| Transitions of 0.12 to 0.2 s. A particle ring on a canvas that fills the viewport | Short transitions. One particle composition as the only atmospheric element | A full-window, always-on field. Ours lives on the Launchpad only, is drawn as orbits, turns slowly, and is still under reduced motion |
| A heading on the left, a large rounded media card on the right, generous white space | The Launchpad's two-part composition | The structure of a marketing page: hero, feature rows, calls to action |

### The other four

| Reference | What Okkutsu takes from it |
|---|---|
| Arc | Panels that come and go and give their space back. One command bar that reaches everything |
| Native macOS apps | System window controls, one toolbar row, system shortcuts, and respect for the system's appearance, motion and contrast settings |
| Ghostty | The terminal is the product. Chrome stays out of it, the terminal keeps its own theme, and speed is a feature |
| AI desktop apps | One calm surface, few visible controls, state said in words |

None of these is copied. The orbit glyph, ink for attention, the Stage with no panel and the
resting split are Okkutsu's own.

## 4. Principles

1. **The terminal is the room.** It takes most of the window, sits on its own sheet, and nothing
   is drawn behind or over its text during normal work.
2. **Nothing is boxed.** Regions are separated by tone, a gap and a little lift. There are no
   panel borders, no dividers between columns and no frames around frames.
3. **One shape carries state.** A ring with a satellite is the brand mark and, in four forms,
   the state of every session. It appears once per session, in its tab.
4. **Ink means "look here".** Attention is shown by inverting a tab to ink, with words. There is
   no orange, no red outline and no badge count.
5. **Media floats.** The Stage has no panel of its own. A video sits on the window canvas while
   it is wanted, and when it is hidden the terminal takes the space back.
6. **Say where things run.** A page playing inside Okkutsu and a page playing in the person's
   browser are labelled differently, every time.
7. **Motion answers an action.** Transitions are short and explain what changed. The only
   atmospheric motion is on the Launchpad.
8. **Controls appear when they apply.** The working bar holds the project, the sessions, the
   Stage toggle and the palette. Everything else lives in the palette or in Settings.

## 5. What is gone, and what replaces it

| Removed | In its place |
|---|---|
| Permanent three-column layouts | One terminal sheet. A second column exists only while the Stage is open or the person has split the view |
| Excessive panel borders | An 8 px gap of canvas between regions and one hairline at 9 percent ink around each sheet |
| Orange outlines around terminal panes | Focus is the lifted sheet and the caret. Attention is on the tab, never around the pane |
| Repeated status indicators | One presence glyph per session, in its tab, and nowhere else |
| Heavy black and grey boxes | A light canvas by default. Dark uses graphite (`#18191B`, `#222326`), never pure black. A playing video is the only dark rectangle in the light appearance |
| Intrusive permission overlays | None. The agent's own prompt in the terminal is the only place to answer |
| Excessive technical metadata | No process ids, token counts, model names or paths in the chrome. A project name and session names |
| Redundant session controls | The tab is the session's only control. Everything else is in the palette |
| Tiny typography | 14 px interface text, 13 px for secondary lines, 12 px only inside key caps, 14 on 22 in the terminal |
| Generic dashboard components | No card grids, stat tiles or badges. The parts are tab, sheet, pill, key cap, presence glyph and media |
| Settings visible during normal use | Settings is a panel behind `⌘,` |
| Decoration that hurts readability | Nothing behind terminal output. The orbit is on the Launchpad only |
| Fake browser controls, dead controls | The Stage has no address bar, no back and forward, no mock tabs. A control is shown only where it has been tested to work |

## 6. Layout

All measurements are in points for a 1440 by 900 window, the size of the prototypes.

### The working window

```
+--------------------------------------------------------------------------------+
| o o o  (mark) harbor-api v  [Claude Code] [zsh] +            Stage   Search    |  52
|  +--------------------------------------------------------------------------+  |
|  |                                                                          |  |
|  |  terminal sheet                                                          |  |
|  |  163 columns by 36 rows                                                  |  |
|  |                                                                          |  |
|  +--------------------------------------------------------------------------+  |
+--------------------------------------------------------------------------------+
   8 px inset on the left, right and bottom
```

### With the Stage docked

```
+--------------------------------------------------------------------------------+
| o o o  (mark) harbor-api v  [Claude Code] [zsh] +           [Stage]  Search    |
|  +----------------------------------------------+   YouTube v     float  hide  |
|  |                                              |  +------------------------+  |
|  |  terminal sheet                              |  |                        |  |
|  |  93 columns by 36 rows                       |  |  video, 560 by 315     |  |
|  |                                              |  +------------------------+  |
|  |                                              |   Title of the video         |
|  |                                              |   Channel   Playing in Stage |
|  |                                              |   pause  mute  Smart Focus on|
|  +----------------------------------------------+                              |
+--------------------------------------------------------------------------------+
   sheet 832 wide, 24 px gap, media column 560 wide, 16 px to the window edge
```

A vertical video uses the same arrangement with a narrower column: the sheet is 1032 wide and
the media is 360 by 640.

### Split, floating, compact

```
 two sessions                       floating Stage                compact, 1024 by 680
+---------------+---------------+  +-----------------------------+ +---------------------+
| [focused]     | [resting]     |  |                 +---------+ | | (mark) [tab] 2 more |
| lifted, white | settles into  |  |  full-width     | video   | | |            +------+ |
| 80 columns    | the canvas    |  |  terminal       +---------+ | |  terminal  |video | |
|               | 80 columns    |  |  163 columns    pause  dock | |  114 cols  +------+ |
+---------------+---------------+  +-----------------------------+ +---------------------+
```

### Measured in the prototypes

| State | Terminal sheet | Grid | Stage |
|---|---|---|---|
| Terminal only | 1424 by 840 | 163 by 36 | Hidden |
| Landscape video docked | 832 by 840 | 93 by 36 | Column 560 wide, media 560 by 315 |
| Vertical video docked | 1032 by 840 | 117 by 36 | Column 360 wide, media 360 by 640 |
| Two sessions | 708 by 840, twice | 80 by 36 each | Hidden. Sound keeps a chip in the bar |
| Stage floating | 1424 by 840 | 163 by 36 | Card 360 wide: media 360 by 202 and a 44 px bar |
| Compact window, 1024 by 680 | 1008 by 620 | 114 by 26 | Floating card 280 wide: media 280 by 158 and a 40 px bar |

The grid numbers use the nominal cell of JetBrains Mono at 14 px, 8.4 by 22. A real terminal
grid rounds the cell to device pixels, so the counts will shift by a column or two. The rules
below are what should survive, not the exact numbers.

### Rules

- **Top bar** 52 high. It holds the system window controls, the project, the session tabs, and on
  the right the Stage toggle and the palette button. Nothing else lives there permanently.
- **Sheets** are inset 8 from the window edge and 8 from each other, with 14 px corners.
- **Sheet padding** is 20 below, 24 at the sides, and whatever is left above after fitting whole
  rows. When a sheet cannot hold 80 columns at 24, the side padding gives way first, down to 12.
  The column count never rises as a sheet narrows.
- **The 80-column rule.** Okkutsu never takes space for itself that would leave the terminal with
  fewer than 80 columns. The Stage docks only while the terminal keeps 80. Otherwise it floats.
- **The Stage** is a column 24 from the sheet and 16 from the window edge: a platform switcher
  with float and hide above the media, the title and source line below it, then the controls.
  The media takes the largest size that fits both the column width and the window height, and
  the stack sits a little above the middle.
- **No empty panel.** When the Stage is hidden there is no placeholder, rail or handle. The sheet
  is the full width.
- **Overlays** (palette, Settings, menus) appear one at a time over a veil. They never stack.

## 7. Components

### Hierarchy

```
Window
+-- Top bar
|   +-- Window controls (system)
|   +-- Project button: mark, project name, chevron
|   +-- Session tabs: presence glyph, name ... and "New session"
|   +-- Now-playing chip (only while sound plays somewhere not visible)
|   +-- Stage toggle
|   +-- Palette button: search icon, key cap
+-- Workspace
|   +-- Terminal sheet, one per visible session
|   +-- Stage, docked (optional)
|       +-- Platform switcher, Float, Hide
|       +-- Media
|       +-- Title, source line
|       +-- Play or pause, mute, Smart Focus switch
+-- Stage, floating (optional, its own always-on-top window)
|   +-- Media, bar: pause, title, dock, hide
+-- Overlay (one at a time)
    +-- Command palette
    +-- Settings
    +-- Menus: project switcher, new session, platform switcher, more sessions

Launchpad (the window before a workspace is open)
+-- Top bar: window controls, palette button, settings
+-- Mark, name, tagline
+-- Headline
+-- Resume card
+-- Recent projects
+-- New workspace, Open folder
+-- Orbit with one pill per detected agent
```

### Parts and their states

| Part | States | Notes |
|---|---|---|
| Presence glyph | Idle: a ring. Working: an arc travelling the ring. Finished: a ring with a centre. Needs you: a full disc | 16 px. The four differ by shape, so they read without colour |
| Session tab | Focused: surface fill with a hairline and lift. Visible: tonal fill (shown in a split, not focused). Hidden: no fill, muted text. Notice: ink capsule | 32 high, 10 px corners |
| Terminal sheet | Focused: the theme's background, lifted. Resting: one step toward the canvas, no lift, full text contrast | Only a split has a resting sheet |
| Pill | Primary: ink. Tonal: quiet fill | 36 high, 40 for the one primary action on the Launchpad |
| Key cap | Plain, or inverse on ink | 20 high, 6 px corners, drawn glyphs |
| Icon button | Idle, hover (tonal), pressed (strong tonal), on (strong tonal with an ink icon) | 32 by 32 in the bar, 16 px icons at 1.5 px stroke |
| Stage media | Playing, paused by the person, paused for an agent (slightly desaturated and dimmed), loading, sign-in not available here | 16 px corners, its own shadow |
| Now-playing chip | Playing or paused | Says where: "playing in Chrome" |
| Palette row | Idle, selected (strong tonal) | 38 high |
| Field and menu button | Idle, focused (2 px signal ring) | 38 high in Settings |

### Not drawn yet

The eight required screens and three more are drawn. These secondary states are specified in
words in section 8 and still need pictures before they are built: the project switcher and
new-session menus, the Stage when empty, loading or unable to sign in, find in terminal, the
close confirmation, the consent sheet for agent hooks, the Settings sections other than
Appearance, and error states.

## 8. Behaviour

### 8.1 Launchpad

The Launchpad is the window before a workspace is open: at launch when there is nothing to
restore, and after the last workspace closes. It is a working screen, and everything on it does
something.

- **Resume.** The card shows the most recent agent session that can be resumed. `↵` opens the
  project and runs that agent's own resume command in a new session. Its second line is the last
  title the session gave its terminal and when it stopped. Okkutsu does not read or keep
  transcripts to write that line. With nothing to resume, the card is not shown and the list
  moves up.
- **Recent projects.** Folders opened as workspaces, newest first. `1` to `4` open them. Plain
  digits are free here because no terminal has focus. Older projects are found in the palette.
- **New workspace** (`⌘N`) opens a shell in the home folder. **Open folder** (`⌘O`) opens a
  workspace rooted in a chosen folder.
- **Detected agents.** Each coding agent found on the person's `PATH` has a pill on the orbit.
  Choosing one starts it in a folder the person picks, with the most recent project offered
  first. Detection only looks for executables. Nothing is installed or changed.
- **No agents found.** The orbit has no pills and the line below it reads "No coding agents
  found on this Mac. A plain shell works too."
- **Motion.** The orbit turns slowly while the Launchpad is the front window, and stops
  otherwise. It gives way to the pointer, gathers at the agent under it, and sends a ripple
  when one is chosen (section 12). Under reduced motion it is still. Opening a project never
  waits for any of it: the Launchpad only fades above the workspace, which already has the
  keys.

### 8.2 Sessions and tabs

A session is one pseudo-terminal running a shell or an agent. The terminal is the real one. It
is never replaced by a chat view.

- `⌘T` opens a menu of what to start: a shell, or any detected agent. `⌘W` closes the session
  and asks first if something is still running. `⌘1` to `⌘9` go to a session.
- **Presence** is read from the best source available for that session, in this order: events
  from the agent's own hook system, where the person has agreed to set it up (section 8.4);
  terminal signals such as the bell, notification sequences and prompt marks; otherwise the
  glyph stays an idle ring. Presence is never guessed from the text on screen.
- **Finished** shows on a session that completed its turn while the person was elsewhere. It
  clears when the session is next focused.
- **Splitting.** `⌘D` splits right, `⇧⌘D` splits down. Each visible session has its own sheet.
  The focused one is lifted, the others rest, and the tabs of all visible sessions carry the
  tonal fill, so the tab row mirrors what is on screen. Dragging the gap resizes, a double click
  evens it out. Okkutsu never refuses a split. The 80-column rule limits only what Okkutsu takes
  for itself.
- **Too many tabs.** Tabs fold from the right into one "N more" menu. Its glyph shows the most
  urgent state inside it: needs you, then finished, then working, then idle. The focused tab and
  any notice never fold.

### 8.3 The Stage

The Stage is a media surface that belongs to Okkutsu. It shows one site at a time.

- **Showing and hiding.** `⌘\` or the Stage button. When shown, the sheet narrows and the media
  arrives beside it. When hidden, it leaves at once and the sheet takes the full width.
- **Choosing what to watch.** The platform switcher above the media lists the platforms Okkutsu
  supports. "Open a link in the Stage" in the palette takes a pasted address. The Stage has no
  address bar and no back or forward buttons. Navigation inside a site is the site's own.
- **Shape.** The Stage follows the video. A landscape video gets a wide column (560 by default),
  a vertical one a narrow column (360 by default). Each shape remembers its own last width.
- **Resizing.** Drag the gap between sheet and media. The media keeps its proportions. The drag
  stops where the terminal would fall under 80 columns.
- **Floating.** `⇧⌘\` or the float button moves the media into a small window that stays above
  other windows, with a bar for pause, title, dock and hide. Docking returns it to the width it
  had. The floating window remembers its own place and size.
- **Sound always has a handle.** If the Stage is hidden while something plays, a chip in the top
  bar shows a pause button, the title and where it is playing. There is never sound without a
  visible control for it.
- **Saying where it runs.** The source line reads "Playing in Stage" when the page runs inside
  Okkutsu. When a site has to play in the person's own browser, the chip reads "playing in
  Chrome" (or whichever browser it is) with an external-link mark, and Okkutsu shows no picture
  it does not have. The two cases never share a label.
- **Signing in.** Okkutsu has no password fields for other services, never imports or reads
  browser cookies, and never pretends to be a different browser. Where a site refuses sign-in
  inside an embedded view, the Stage says so in place of the media and offers two things: keep
  watching signed out, or open the site in the browser.
- **Controls only where they are proven.** Pause and mute appear for a platform only after they
  have been tested on it. Until then the Stage shows the site with the site's own controls, and
  Smart Focus can notify but not pause. Settings lists each platform with what has been tested.
  The prototypes show YouTube with pause and mute to illustrate the layout. That is not a claim
  that either works.
- **What the Stage does not do.** It does not remove advertising, work around content
  protection, or collect anything from feeds.
- **Isolation.** Site content runs apart from the terminal, with no path to the pseudo-terminal
  or to native shell functions. Okkutsu sends the Stage three messages: play, pause and mute.
  The Stage sends back the title, whether it is playing, and the video's shape. Nothing else
  crosses.

### 8.4 Smart Focus

Smart Focus tells the person that an agent is waiting, and can quiet the media while it does.
It never answers for them.

**When it speaks.** An agent asks for permission, asks a question, or stops with an error.
Finishing a turn shows the finished glyph only. A notice for finishing is an option, off by
default.

**How it knows.** From the agent's own hook or plugin events. Okkutsu sets these up only after
the person agrees, on a sheet that shows the exact file and the exact lines to be added, and
that says how to remove them. Existing configuration is never overwritten. Without hooks,
Smart Focus falls back to the terminal bell and notification sequences. Where a session offers
neither, Smart Focus is off for it and Settings says so.

**What happens.**

1. The session's tab becomes the notice: an ink capsule with a full disc, the session's name
   with "needs you", the reason in a few words, and the shortcut that goes there.
   "Claude Code needs you  Wants to run a command  `⌘1`".
2. If media is playing and the person chose it, the media pauses or mutes and dims slightly.
   Under it: "Paused for Claude Code. Press play when you are done."
3. If Okkutsu is not the front app and the person allowed it, one system notification with the
   same words. Clicking it brings the session forward.

**What never happens.** Focus does not move. The terminal does not switch. Nothing covers the
terminal. Okkutsu shows no Approve or Deny of its own, sends no keystrokes to the agent, and
never approves a command. The agent's own prompt, inside the terminal, is the only place to
answer.

**Getting there.** Click the notice, press its shortcut, or open the palette, where "Go to the
session that needs you" is listed first whenever one exists.

**Clearing.** The notice stays until the person touches that session, by clicking in it or
typing into it, or until the agent stops waiting. Media does not resume on its own. The person
presses play.

**Several at once.** Each tab carries its own notice. Ordinary tabs fold before a notice loses
its words. The line under the media names the first and counts the rest: "Paused for Claude
Code and 1 more."

### 8.5 Command palette

`⇧⌘P` opens it. `⌘K` stays what it is in a terminal: clear. The palette searches commands,
sessions and projects, grouped as Sessions, Stage and Workspace, with each shortcut shown on
its row. `↑` and `↓` move, `↵` runs, `esc` closes and returns focus to where it was. The palette
is what lets the bar stay short: anything without a permanent control is here.

### 8.6 Settings

`⌘,` opens a panel over the workspace, 960 by 648, with eight sections.

| Section | Holds |
|---|---|
| General | What opens at launch, the default shell, asking before closing a running session, checking for updates by hand |
| Appearance | Interface: match the system, light or dark. Terminal theme, one for each appearance. Interface text size, terminal font, motion |
| Terminal | Font, size, line height, cursor, scrollback, Option as Meta, bell |
| Stage | Which side it docks on, which platforms are listed and what has been tested on each, what happens to playback when hidden, the browser link |
| Smart Focus | Which events speak, what the media does (pause, mute or nothing), system notifications |
| Agents | The agents found and where, and for each one whether its hook is set up, with "Show the change" before anything is written and "Remove" after |
| Shortcuts | Every shortcut, with rebinding |
| Privacy | What is stored on this Mac (recent projects, window layout, settings) and what is not (terminal contents, source code, credentials for other services). No telemetry |

The interface appearance and the terminal theme are separate choices. The interface can match
the system while the terminal stays on one theme, or each appearance can have its own.

### 8.7 Keyboard

Every action has a shortcut or a palette entry. All of these can be rebound.

| Action | Keys |
|---|---|
| Command palette | `⇧⌘P` |
| New session | `⌘T` |
| Close session | `⌘W` |
| Go to session 1 to 9 | `⌘1` to `⌘9` |
| Next or previous session | `⇧⌘]` or `⇧⌘[` |
| Split right, split down | `⌘D`, `⇧⌘D` |
| Move focus between sheets | `⌥⌘` with an arrow |
| Show or hide the Stage | `⌘\` |
| Float or dock the Stage | `⇧⌘\` |
| New workspace | `⌘N` |
| Open folder | `⌘O` |
| Settings | `⌘,` |
| On the Launchpad: resume, open a recent project | `↵`, `1` to `4` |
| In the terminal: clear, copy, paste, find, text size | `⌘K`, `⌘C`, `⌘V`, `⌘F`, `⌘+` `⌘-` `⌘0` |

While a sheet has focus, `Tab` and every unmodified key belong to the terminal. Okkutsu's own
controls are reached with the shortcuts above and the palette.

## 9. Typography

> Replaced by section 21 (D-053). Kept as the record of what v0.1 to v0.3's first build used.

Two families. The interface is never monospace, and the terminal is never anything else.

| Role | Face | Size on line height | Weight | Tracking | Used for |
|---|---|---|---|---|---|
| Display | Geist | 56 on 58 | 500 | -0.035em | The Launchpad headline only |
| Wordmark | Geist | 24 on 32 | 600 | -0.02em | The name beside the mark |
| Title | Geist | 22 on 28 | 500 | -0.01em | Panel titles |
| Input | Geist | 16 on 24 | 400 | 0 | The palette's search field |
| Lead | Geist | 15 on 22 | 400 or 500 | 0 | Tagline, card and media titles |
| Body | Geist | 14 on 20 | 400, 500 for emphasis | 0 | Default interface text |
| Control | Geist | 13.5 on 20 | 400, 500 when selected | 0 | Tabs, bar buttons, list details |
| Caption | Geist | 13 on 18 | 400 | 0 | Secondary lines, field labels |
| Key cap | Geist | 12 on 20 | 500 | 0 | Inside key caps only |
| Terminal | JetBrains Mono | 14 on 22 | 400, 700 for bold | 0 | Everything on a sheet |

- The fallback for Geist is the system face (`-apple-system`), so the interface still reads
  correctly before the font loads or if it is not bundled. The fallback for JetBrains Mono is
  `ui-monospace`.
- Nothing in the interface is smaller than 12, and 12 appears only inside key caps.
- Sentence case everywhere. No all-caps labels, no letterspaced labels.
- Times and counts in lists use tabular figures.
- Interface text has three sizes in Settings: small, default and large. The terminal's size is
  separate and changes with `⌘+` and `⌘-`.
- Both families are distributed under the SIL Open Font License. The licence files should be
  checked again when the fonts are bundled.

## 10. Colour and appearance tokens

> Replaced by section 21 (D-053): the tokens, the terminal themes and their source of truth
> (`app/web/js/tokens.js`) are named there. Kept as the record of the earlier palette.

Okkutsu follows the system appearance by default and can be set to light or dark by hand. The
values below are the ones in the prototypes. The source of truth is
`design/prototype/lib.js`.

### Interface

| Token | Role | Light | Dark |
|---|---|---|---|
| `canvas` | Window background | `#F7F7F5` | `#18191B` |
| `surface` | Focused tab, cards on the canvas | `#FFFFFF` | `#222326` |
| `raised` | Palette, Settings, floating Stage | `#FFFFFF` | `#2B2C30` |
| `sunken` | Wells, and fields and key caps on dark panels | `#EAEAE7` | `#313237` |
| `text` | Text, active icons | `#222326` | `#ECECE9` |
| `text-muted` | Secondary text | `#62636A` | `#A6A7AE` |
| `icon` | Idle icons and glyph rings | `#717278` | `#8D8E96` |
| `line` | Hairline around sheets, between rows | ink at 9% | white at 8% |
| `line-strong` | Edges of fields, key caps and panels | ink at 16% | white at 15% |
| `tonal` | Quiet fill: visible tab, tonal pill, chip | ink at 5.5% | white at 7% |
| `tonal-strong` | Selected row, a switch that is on | ink at 9% | white at 11% |
| `signal` | Working state, focus ring, links | `#3F5BAA` | `#A7B7DF` |
| `settled` | Finished state, success | `#2E6B54` | `#A9C9BA` |
| `ink` | Notice and primary button fill | `#222326` | `#ECECE9` |
| `on-ink` | Text on ink | `#F7F7F5` | `#222326` |
| `on-ink-muted` | Secondary text on ink | `#C3C4CA` | `#56575E` |
| `on-ink-tonal` | Key cap on ink | white at 14% | ink at 10% |
| `veil` | Over the workspace, behind a panel | canvas at 66% | canvas at 68% |
| `window-edge` | The window's inner hairline | ink at 12% | white at 10% |
| `decor-blue` | Orbit, selection tint | `#A7B7DF` | `#A7B7DF` |
| `decor-sage` | Orbit, added-line tint | `#A9C9BA` | `#A9C9BA` |

How this differs from the starting palette in the brief:

- Canvas, primary surface, secondary surface, primary text, blue and sage are used as given.
- Muted text is darker. The given `#717278` measures 4.47 to 1 on the canvas and 3.98 to 1 on
  `#EAEAE7`, below the 4.5 that body text needs. `#62636A` passes on every light surface.
  `#717278` stays as the icon colour, where 3 to 1 is the requirement.
- The blue and sage are decorative in the light appearance, as the brief names them. They are
  too light for text on white, so the light appearance has deeper versions for state: `signal`
  and `settled`. In the dark appearance the original blue and sage are legible and serve as
  `signal` and `settled` directly.
- Dark is graphite throughout. Its darkest value is `#18191B`. Pure black is not used.

### Terminal themes

The terminal's colours are its own. Two themes ship, and each appearance has one assigned:
Paper when Okkutsu is light, Graphite when it is dark. Either can be assigned to either. The
picker is built so more themes can be added. Importing third-party theme files is not part of
this proposal.

| | Paper | Graphite |
|---|---|---|
| Background | `#FFFFFF` | `#222326` |
| Foreground | `#222326` | `#E4E4E1` |
| Faint text | `#62636A` | `#A0A1A8` |
| Cursor | `#222326` | `#E4E4E1` |
| Text under the cursor | `#FFFFFF` | `#222326` |
| Selection | `#DCE2F0` | `#454A56` |
| Background of a resting split | `#FBFBFA` | `#1E1F22` |

| | Name | Paper | On its background | Graphite | On its background |
|---|---|---|---|---|---|
| 0 | Black | `#222326` | 15.71 | `#18191B` | 1.12 |
| 1 | Red | `#B0443A` | 5.62 | `#E5A49B` | 7.57 |
| 2 | Green | `#2E6B54` | 6.27 | `#A9C9BA` | 8.79 |
| 3 | Yellow | `#8B6418` | 5.34 | `#DBC48C` | 9.19 |
| 4 | Blue | `#3F5BAA` | 6.39 | `#A7B7DF` | 7.84 |
| 5 | Magenta | `#7A4D9B` | 6.25 | `#C9B0DE` | 8.04 |
| 6 | Cyan | `#2A6C7F` | 5.92 | `#9FCBD6` | 8.97 |
| 7 | White | `#62636A` | 5.98 | `#C9CACF` | 9.60 |
| 8 | Bright black | `#717278` | 4.79 | `#8D8E96` | 4.82 |
| 9 | Bright red | `#C63D30` | 5.11 | `#F0B8B0` | 9.12 |
| 10 | Bright green | `#1F7A58` | 5.27 | `#BFDCCD` | 10.73 |
| 11 | Bright yellow | `#9A6A00` | 4.73 | `#E8D5A4` | 10.84 |
| 12 | Bright blue | `#3450C4` | 6.79 | `#BECBEC` | 9.68 |
| 13 | Bright magenta | `#8E44B8` | 5.72 | `#D9C5EA` | 9.82 |
| 14 | Bright cyan | `#177A92` | 4.96 | `#B7DCE5` | 10.76 |
| 15 | Bright white | `#3B3C41` | 11.00 | `#F4F4F1` | 14.26 |

Notes on the themes:

- On a light sheet, "white" and "bright white" are greys that stay readable. A program that
  prints white text should not vanish on Paper.
- Black on Graphite is a background colour. It is not expected to read as text there, which is
  the usual arrangement for a dark theme.
- A theme sets the default foreground and background, the cursor, the selection and the sixteen
  colours. A program that sends its own 24-bit colours keeps them. Agents colour their own
  diffs, so the red and green rows in the prototypes show the intended feel, and the real rows
  will be whatever the agent draws.
- Only the six hues, the foreground and the faint colour appear in the prototypes. The bright
  colours, selection and cursor text are proposed values that have been measured for contrast
  and have not been seen in use.

### Contrast

Ratios computed by `design/prototype/contrast.js`. Text needs 4.5 to 1, icons and glyphs 3 to 1.
Every pair passes.

| Interface pair | Light | Dark |
|---|---|---|
| Text on canvas | 14.65 | 14.86 |
| Text on surface | 15.71 | 13.28 |
| Text on raised | 15.71 | 11.78 |
| Text on sunken | 13.04 | 10.80 |
| Muted text on canvas | 5.57 | 7.34 |
| Muted text on surface | 5.98 | 6.55 |
| Muted text on raised | 5.98 | 5.82 |
| Muted text on sunken | 4.96 | 5.34 |
| Signal on canvas | 5.95 | 8.78 |
| Signal on surface | 6.39 | 7.84 |
| Settled on canvas | 5.85 | 9.84 |
| Settled on surface | 6.27 | 8.79 |
| Icon on canvas | 4.47 | 5.40 |
| Icon on surface | 4.79 | 4.82 |
| Notice title on ink | 14.65 | 13.28 |
| Notice reason on ink | 9.03 | 6.07 |

| Terminal pair | Paper | Graphite |
|---|---|---|
| Foreground on the sheet | 15.71 | 12.33 |
| Faint text on the sheet | 5.98 | 6.10 |
| Foreground on a resting sheet | 15.18 | 12.94 |
| Faint text on a resting sheet | 5.77 | 6.40 |
| Foreground on the selection | 12.11 | 6.96 |
| Text under the cursor | 15.71 | 12.33 |
| Faint text on an added row, as tinted in the prototypes | 5.03 | 4.69 |
| Faint text on a removed row, as tinted in the prototypes | 5.17 | 4.86 |

## 11. Space, shape and depth

> Replaced by section 21 (D-053): there are no radii, no shadows and no fills now. The 4 px
> spacing base and the bar's height stand.

**Spacing** uses a 4 px base: 2, 4, 8, 12, 16, 20, 24, 32, 48. Fixed heights: top bar 52,
controls in the bar 32, pills 36, palette rows and fields 38, the Launchpad's primary action 40,
Launchpad rows 48, a terminal row 22.

**Corners**

| Radius | Used on |
|---|---|
| 6 | Key caps |
| 10 | Controls, tabs, fields, rows |
| 14 | Terminal sheets |
| 16 | Media, cards |
| 18 | Floating panels: palette, Settings |
| Full | Pills |

A shape nested inside another uses the outer radius less the padding between them, as with a
7 px segment inside a 10 px control.

**Depth** has three levels and no others.

| Level | Used on | Light | Dark |
|---|---|---|---|
| Sheet | Focused terminal sheet, focused tab, cards | `0 1px 2px rgba(34,35,38,0.04)` with the hairline | `0 1px 2px rgba(0,0,0,0.25)` with the hairline |
| Media | The video on the Stage | `0 18px 44px rgba(34,35,38,0.18), 0 2px 8px rgba(34,35,38,0.08)` | `0 20px 50px rgba(0,0,0,0.5), 0 2px 8px rgba(0,0,0,0.3)` |
| Float | Palette, Settings, floating Stage | `0 24px 60px rgba(34,35,38,0.16), 0 3px 10px rgba(34,35,38,0.06)` | `0 28px 70px rgba(0,0,0,0.55), 0 3px 12px rgba(0,0,0,0.35)` |

In the dark appearance, height is carried mostly by a lighter surface (`canvas`, `surface`,
`raised`) and less by shadow. There is no blur and no translucency in the working window. The
veil is a flat tint.

## 12. Motion

Since v0.2.1 this is **Orbital Motion** (D-046): the same durations and curves as approved,
carried through everything that arrives, changes and leaves, and an orbit that answers. It is
one system with four rules, and every part below follows them.

1. **Nothing waits for it.** What arrives can be used from its first frame. What leaves is
   out of reach of keys, pointer and assistive technology at once, and only fades after that.
   No animation is queued behind another; a change made while one runs takes effect at once
   and the motion carries on from where things are.
2. **Terminal text does not move.** It appears as the program writes it, at its new size and
   place at once, and reflows without easing. Nothing behind it animates. Only a sheet's far
   edge moves over it.
3. **It follows state.** Motion shows that something changed: a tab that is new, the tab now
   in front, an agent starting to work, a choice that moved. Drawing the same state again
   shows nothing.
4. **It costs next to nothing when nothing is happening**, and is off under reduced motion.

| Duration | Used for |
|---|---|
| 120 ms | Hover and press, hiding the Stage, closing a panel, a choice changing in the Switch |
| 180 ms | Things arriving: palette, menus, Settings, a new tab, a tab coming to the front or turning into a notice, another project's name and tabs, a change of appearance, the Launchpad leaving |
| 240 ms | Layout changing: the Stage docking or changing shape, a split opening or closing |
| 260 ms | A state landing with a little overshoot: an agent's glyph when its state turns, a handoff step when it is done |
| 320 ms | The Launchpad arriving: its column, line by line 26 ms apart, and the agents' pills |

- Arriving and moving use `cubic-bezier(0.2, 0, 0, 1)`. Leaving uses `cubic-bezier(0.4, 0, 1, 1)`.
  The two that land (260 ms, and the pills) use `cubic-bezier(0.2, 1.3, 0.3, 1)`, which passes
  its mark by a few percent and settles.
- **Panels and menus.** A panel arrives with its opacity and a rise of 6 px (the palette comes
  down 6 px, from where it hangs); a menu grows from the corner it hangs from, from 96
  percent. Closed, it is taken out of the page at that moment and fades for 120 ms in a place
  nothing can reach. A panel that another replaces does not fade under it.
- **Tabs.** A new tab arrives from 92 percent. The tab that comes to the front, and a tab that
  turns into a notice, cross to their fill. The tabs of a project that was just opened do not
  arrive one by one: the project's name and its tabs come in together, 3 px.
- **The working arc**, one turn in 2.2 s, is still the only looping motion in the working
  window and is 16 px across. It gathers speed and eases off once a turn, and a tab drawn
  again carries the turn on. It is a layer of its own over its ring, so turning it paints
  nothing. When an agent's state turns, its glyph lands at its new shape.
- **Layout.** A change made in one step eases: the Stage shown, hidden, docked, floated, its
  shape or side changing, a split opening or closing. A sheet eases its width and height and
  never its corner; a sheet whose corner has to move goes there at once. A new sheet is
  uncovered from its own corner. A conversation is not eased, because it would wrap its text
  again at every width on the way. The Stage's column comes in 16 px from its side and its
  own view fades in where it lands (240 ms docked, 180 ms floating); neither is moved or
  resized in steps. A drag, a window being resized, another tab into the same pane and
  another project are not changes in one step: those follow directly.
- **Appearance.** Light to dark and back, the window's own colours cross over in 180 ms. The
  terminal's change at once.
- **The orbit.** Eleven rings of short dashes on a tilted disc, the approved picture, now a
  little alive. Each ring is slightly out of round and turns its long axis slowly; each dash
  keeps its own pace, faster when nearer, with periods that grow with radius to the power
  1.5 as real orbits do (170 s to 1129 s); a slow ripple runs along each ring. Left alone it
  is drawn ten times a second, never at the display's rate. It answers, and is drawn with the
  display (sixty times a second at most) only while it does:
  - the pointer: dashes within 130 px give way by up to 16 px and are carried a little round
    it; a pointer that rests for 1.6 s lets them close in again;
  - an agent: the dashes gather at the pill under the pointer or holding the keyboard, and
    the pointer on that pill pushes nothing;
  - choosing an agent: a ripple leaves its pill across the orbit, for 0.9 s;
  - arriving: it opens out over 0.9 s; leaving: it opens further and fades with the Launchpad,
    above a workspace that is already in use.
  It runs only on the Launchpad and only while that window is in front. Its canvas covers the
  orbit, about two fifths of the window, and not the window.
- **Reduced motion.** With the system setting on, or Motion set to reduced in Settings,
  transitions become cuts or cross-fades of 120 ms at most, nothing is eased or carried, the
  orbit is the approved still picture and answers nothing, and the working glyph is a still
  arc. Its shape still tells it apart from the other three states.
- **Low Power Mode.** The orbit keeps to its ten drawings a second and answers nothing.
  Everything else is as usual: it is short and happens once.
- **A window that is not in front** has a still orbit, as before, and starts no transition.
- **Cost.** No transition may delay a keystroke reaching the terminal or the terminal's reply
  reaching the screen. The self-test measures it on every run (TESTING.md A-2, "Motion"): how
  often the orbit is drawn left alone and while it answers, what a drawing costs, the gaps
  between the display's frames meanwhile, what the app's three processes use in each state,
  and the echo of keys typed while the layout eases against the same change made as a cut.
  The numbers are in RELEASE-READINESS.md.

## 13. Window sizes

Columns and rows for a terminal-only window, from the prototype's cell (8.4 by 22):

| Window width | Columns | | Window height | Rows |
|---|---|---|---|---|
| 1024 | 114 | | 680 | 26 |
| 1280 | 144 | | 800 | 31 |
| 1440 | 163 | | 900 | 36 |
| 1512 | 172 | | 982 | 40 |
| 1728 | 198 | | 1117 | 46 |
| 1920 | 220 | | 1080 | 44 |
| 2560 | 297 | | 1440 | 60 |

As a window narrows, secondary things leave before essential things shrink, in this order:

1. The now-playing chip keeps its pause button and drops its text.
2. The Stage toggle and the palette button drop their label and key cap and become icons.
3. The project name folds into the mark.
4. Tabs fold from the right into "N more". The focused tab and any notice stay.
5. The Stage narrows to its minimum (media 400 wide for landscape, 270 for vertical), and when
   even that would leave the terminal under 80 columns, or the stack would not fit the height,
   it floats.

The terminal's text size never changes on its own.

- **Side-by-side sessions** keep 80 columns each from a window width of about 1416. At 1512 a
  two-way split gives 82 each, at 1728 it gives 95. Narrower than that, a split still happens
  because the person asked for it, and the sheets are simply narrower.
- **Large displays.** The sheet grows without a maximum width. The Stage keeps the width it was
  given and can be dragged up to half the window.
- **Full screen.** The same layout. The top bar stays, because it holds the tabs.
- **Keyboard.** Whatever folds away remains reachable by its shortcut and in the palette.

## 14. Accessibility

- **Contrast.** All text meets 4.5 to 1 and all icons and state glyphs meet 3 to 1, in both
  appearances and both terminal themes (section 10).
- **Not by colour alone.** The four presence states differ in shape. A notice uses words. A
  resting sheet differs from a focused one by lift and tone, and its text keeps full contrast.
- **Focus.** A 2 px ring in the signal colour, 2 px away from the control, on every control.
- **Pointer targets.** 32 by 32 in the bar. The smallest target anywhere is 24 by 24.
- **Screen readers.** The tabs are a tab list. A tab's name includes its state: "Claude Code,
  working". A notice is announced once, politely: "Claude Code needs you. Wants to run a
  command." Stage controls are named for what they do. What the terminal's own contents offer a
  screen reader depends on the terminal engine and has to be tested.
- **System settings.** Reduced motion is followed (section 12). Increased contrast strengthens
  the hairlines and replaces muted text with full text. Reduced transparency makes the veil
  opaque.
- **Text size.** Interface text has three sizes. The terminal's size is independent.
- **Keyboard.** Everything can be done without a pointer (section 8.7).

## 15. Words

Plain, in sentence case, and about what happens next.

| Place | Text |
|---|---|
| Launchpad headline | Pick up where you left off. |
| Under the orbit | Three agents found on this Mac. Pick one to start. |
| No agents | No coding agents found on this Mac. A plain shell works too. |
| Notice | Claude Code needs you. Wants to run a command |
| Under paused media | Paused for Claude Code. Press play when you are done. |
| Source line | Playing in Stage |
| Chip | playing in Chrome |
| Settings, terminal theme | The terminal keeps its own colours. Choose one for each appearance. |
| Palette field | Search commands, sessions and projects |

- An action keeps one name everywhere. The Stage is shown and hidden, floated and docked.
- No exclamation marks, no apologies, no internal terms. "Hook" appears only in Settings, under
  Agents, because that is the agents' own word for it.
- When something cannot be done, the message says what happened and what the person can do.

## 16. Branding

The public names stay configurable. They live in one place and are read from there, never
typed into a screen:

| Key | Current value |
|---|---|
| Product name | Okkutsu Terminal |
| Application name | Okkutsu |
| Command | `okkutsu` |
| Tagline | The terminal for the AI generation. |
| Repository | `okkutsu/terminal` |

The remote this work was pushed to is `Okkutsuuu/terminal`, which is one more reason the
repository name is read from configuration.

The mark is the sleeping cat from the owner's brand package, `design/brand/Okkutsu-Final`
(replaced the ring and satellite on 13 December 2026, DECISIONS.md D-021). Its toolbar drawing is
used up to 32 px wide and the full drawing above that, with the package's dark variant in the dark
appearance. It is one component, so a change of name or mark touches one file. In the prototype source the name and tagline are literals in the Launchpad function. In
the application they come from the branding configuration.

## 17. Release boundaries

This is a change of direction for the design of version 0.1. It adds no functionality.

Not designed here and not to be built during the redesign:

- the universal provider selector
- the expansion of OAuth sign-in
- the engine for continuing work across agents
- native screenshot attachments

Not to be rewritten for the sake of appearance: the terminal engine, the media engine, the
authentication architecture, and any native integration that works.

The layout does not reserve visible space for later features. When they come they have natural
places: a provider choice inside the "New session" menu, continuity on the Launchpad's resume
card, attachments as a palette command.

## 18. Not verified, and decisions needed

Nothing in this design has run on a Mac. These points are assumptions until they are tested on
the development machine, and the design changes if they fail.

| Assumption | If it fails |
|---|---|
| A site can be embedded in the Stage and played there | That platform uses the browser fallback and is labelled as playing in the browser |
| Sign-in inside the embedded view works for a platform. Google documents that it blocks its OAuth sign-in in embedded web views | The Stage offers signed-out viewing or the browser, as in section 8.3 |
| Pause and mute can be driven for a platform | The controls are not shown for it, and Smart Focus only notifies |
| The Stage can learn a video's title and shape from the page | The person chooses wide or tall, and the title line is left out |
| Each agent has a command that resumes its last session | The resume card opens the project and starts the agent fresh, and says so |
| A floating window can stay above other windows, including full-screen ones | Floating is limited to the Okkutsu window's own space |
| Agents expose events for "waiting for permission" and "finished". Claude Code, Codex and OpenCode each document a hook or plugin system | Smart Focus falls back to the bell and notification sequences for that agent |
| The terminal engine can report the bell, notifications and prompt marks per session | Presence shows only what hooks provide |
| Resizing the Stage reflows the terminal smoothly | The sheet resizes at the end of the drag |
| The interface renders in the application's web view as it does in Chromium | Adjust for WebKit. The prototypes have been rendered only in Chromium |

Decisions for the owner of the product:

1. Is this the direction? Approval is needed before the production interface is touched.
2. When the Stage is hidden while playing: keep playing with the chip (proposed), or pause?
3. When an agent needs the person: pause the media (proposed), mute it, or leave it alone?
4. At launch: show the Launchpad when there is nothing to restore (proposed), or always?
5. Where is the version 0.1 code, so the design can be reconciled with what exists?

## 19. How the prototypes were checked

| Check | Result |
|---|---|
| Contrast of every colour pair the design relies on (`contrast.js`) | All pass. One pair failed on the first run, faint text on an added row in Graphite at 4.23, and the tint was softened to reach 4.69 |
| Structure of the canvas artboards (`lint.js`): closed elements, quoted attributes, labelled icon buttons, no outside requests except the font stylesheet | 21 of 21 pass |
| Rendering in headless Chromium | All 21 render. Geist 400, 500, 600 and JetBrains Mono 400, 700 load. No failed requests |
| The same boards in the design canvas viewer against the plain renders, pixel by pixel | Mean difference 0.02 to 0.05 out of 255 on all 21, repeated after the final edits. The viewer reported no errors |
| Plain pages against canvas artboards | Identical output, apart from antialiasing noise on a few hundred glyph-edge pixels that also appears between two renders of the same page |
| Motion in the live pages | Eleven orbit animations run, with periods from 170 s to 1129 s. Between 0 and 40 s only the orbit changes on the Launchpad. In the workspace only the working glyph and the caret change |
| A live page in a 720 by 520 viewport | Scales to 720 by 450, centred, without scrolling |

Not checked: WebKit, a real Mac display, VoiceOver, a real terminal engine's cell metrics, and
performance of any kind.

## 20. Sources

- [Google Antigravity](https://antigravity.google/), the primary visual reference, inspected in
  a browser on 12 and 13 December 2026
- [Upcoming security changes to Google's OAuth 2.0 authorization endpoint in embedded webviews](https://developers.googleblog.com/en/upcoming-security-changes-to-googles-oauth-20-authorization-endpoint-in-embedded-webviews/)
- [Claude Code hooks](https://code.claude.com/docs/en/hooks)
- [Codex hooks](https://developers.openai.com/codex/hooks)
- [OpenCode plugins](https://opencode.ai/docs/en/plugins/)
- [Chrome native messaging](https://developer.chrome.com/docs/extensions/develop/concepts/native-messaging)
- [Web Content Accessibility Guidelines 2.2](https://www.w3.org/TR/WCAG22/), for the contrast
  and target-size thresholds
- [Geist](https://vercel.com/font) and [JetBrains Mono](https://www.jetbrains.com/lp/mono/)
- [ontivum.com](https://ontivum.com/), the owner's reference for section 21, read on the
  development Mac on 19 December 2026
- [Hanken Grotesk](https://fonts.google.com/specimen/Hanken+Grotesk) and
  [Fragment Mono](https://fonts.google.com/specimen/Fragment+Mono)

## 21. The look since 19 December 2026

The owner saw the first v0.3 build and a first dark rework of it, and said of both that the
interface "still looks AI-ish and lacks personality", naming ontivum.com as the design it
should have the feel of. That site was read on the development Mac (its styles, measures and
how its figure is drawn), and the interface was redrawn in its language. This section is the
specification; D-053 is the decision. The source of truth for values is
`app/web/js/tokens.js` and `app/web/css/app.css`.

### The idea

The window is set like a page of print. One page colour, four greys of ink, hairlines in two
weights and one blue. **Nothing is filled, shaded or rounded.** A control is a word. What is
chosen or at work is a 1 px line of the blue along a hairline that was already there. The one
thing that is ever filled is what waits on the person.

The reference is a light site. The light appearance follows it closely; the dark appearance
is the same page with the ink and the paper changed over. That inversion is Okkutsu's own
choice, made because a terminal is used in the dark at least as much as in the light.

### Type

| Role | Face | Size on line height | Weight | Tracking | Used for |
|---|---|---|---|---|---|
| Display | Hanken Grotesk | clamp(44, 5.4 % of the window width, 80), line height 0.98 | 470 | -0.036em | The Launchpad's headline; an empty Stage |
| Wordmark | Hanken Grotesk | 22 | 560 | -0.035em | The name beside the mark |
| Title | Hanken Grotesk | 34 on 36 (26 in a dialog) | 470 | -0.03em | Panel titles |
| Composer | Hanken Grotesk | 20 on 30 (18 on 26 in a conversation) | 400 | -0.01em | The Launchpad's composer, a conversation's field |
| Lead | Hanken Grotesk | 18 on 27 | 400 | 0 | The tagline |
| Label | Hanken Grotesk | 15 on 20 | 500 | 0 | Section labels ("Sessions", "Recent projects"), in the second ink |
| Body | Hanken Grotesk | 14 on 20 | 400 | 0 | Default interface text |
| Caption | Fragment Mono | 12 on 17 | 400 | 0 | What names a figure, a path, an address, a state; nothing else |
| Key cap | Fragment Mono | 11 | 400 | 0 | Inside key caps |
| Terminal | JetBrains Mono | 14 on 22 | 400, 700 for bold | 0 | Everything on a sheet, and code in a conversation |

- One face for the interface. The second, monospaced, is for captions only. The terminal and
  code keep JetBrains Mono.
- Weight 470 for display type is the reference's: between regular and medium, on a variable
  font. Sentence case everywhere; no capitals for labels, no letterspacing.
- The fallbacks are the system faces, so the page reads before the fonts load.
- All three families are under the SIL Open Font License; their licence files are in the
  bundle beside them (TOOLING.md). Geist stays in the bundle only for the floating Stage's
  bar, which AppKit draws and which cannot load a web font.
- The three interface text sizes in Settings stand (0.93, 1, 1.1).

### Colour

| Token | Role | Light | Dark |
|---|---|---|---|
| `canvas`, `surface` | The page, and the sheets on it | `#FAFAF8` | `#0B0C0B` |
| `raised` | Panels and menus over the veil | `#FFFFFF` | `#111211` |
| `sunken` | A code block in a conversation | `#F2F2EF` | `#171817` |
| `text` | Ink | `#171817` | `#F2F2EE` |
| `text2` | Second ink: secondary text, idle words | `#575A57` | `#A6A9A4` |
| `icon` | Third ink: captions, glyphs, placeholders | `#696C6A` | `#878A85` |
| `line` | Hairline | `#E2E3DF` | `#222422` |
| `line2` | Rule: a stronger hairline, field underlines, panel edges | `#C9CBC7` | `#3B3E3B` |
| `signal`, `ok`, `attn` | The blue as text or a line | `#1747FF` | `#6685FF` |
| `inv` with `inv-text` | The blue as a fill, with white on it | `#1747FF`, `#FFFFFF` | the same |
| `veil` | Behind a panel | the page at 84 % | the page at 84 % |

- **One blue, and it means one thing:** this is live, chosen, or needs you. It is the focus
  ring (1 px, offset 3), the selection, the line under what is at work, the row that is
  selected, a link under the pointer, and the tab of a session that waits on the person,
  which is the only filled control in the interface.
- There is no second accent, no status green or amber in the interface, and no gradient.
  An agent's own colours on a terminal sheet are the agent's.
- Contrast on the page, measured: ink 17.0 and second ink 6.7 on light; third ink 5.1; the
  blue as text 5.9 on light and 5.9 on dark; second ink 8.2 and third ink 5.6 on dark; white
  on the blue fill 6.2. Nothing that is read is under 4.5.
- Increased contrast (macOS) folds the second and third inks into the ink and the hairline
  into the rule.

**Terminal themes** are four, each with all sixteen colours, a resting tone for a sheet that
is not the focused one of several, and the blue for selection: Paper (`#FAFAF8`, the light
default), Ink (`#0B0C0B`, the dark default), Midnight (`#0A0F1F`) and Graphite (`#222326`).
The engine is told the sheet's real colour with no opacity, never "transparent" (D-054).

### Shape, space and depth

- No radius anywhere but 2 px on a key cap. No shadow. No fill but the notice tab, the
  selection, a switch that is on and a chosen radio.
- Hierarchy comes from hairlines: `line` between rows and around nothing; `line2` under a
  field; one full-ink rule at the head of each list (the board, a conversation's composer, a
  panel's top edge).
- Space keeps the 4 px base. The page's margin is 3.4 % of the window width, between 28 and
  48; the gutter between its two halves is 24. The top bar is 52 high and has a hairline
  under it.
- Sheets fill the window under the bar, edge to edge, divided by the hairline. With several
  in sight the focused one carries a 1 px line of the blue along its top; the others rest in
  the theme's resting tone.
- Panels (palette, Settings, the Switch, project context, a handoff, Agents) are flat
  rectangles in `raised` with a `line2` edge and an ink top edge, over the veil. Menus the
  same.
- The docked Stage's media is a plain rectangle with square corners and no shadow. The
  floating Stage is a macOS window and keeps the system's corners.

### Controls

- A button is a word in the second ink that turns to ink under the pointer. The main action
  of a place is a word with a 1 px underline ("Start", "Send", "Hand over to Claude Code");
  it turns blue under the pointer. A destructive one is worded, not coloured.
- A key cap follows the word it belongs to, in the caption face, in a hairline box.
- Tabs are words on the bar; the one in front has a 1 px ink line on the bar's hairline. A
  tab can be given a name by the person (double click, or Rename session); the name is kept
  with the session and told to no agent.
- A filter is a row of words with small counts; the chosen one is underlined.
- A field is a line: no box, a `line2` underline that turns blue with the keyboard in it.
- A switch is a small square track with a square knob; on, it is filled with the blue. A
  segmented choice is a row of words, the chosen one underlined.
- Icons remain only where a word cannot stand: the mark, presence glyphs, back, forward and
  reload in the Stage's address row, close, the chevron of a menu, and the narrow bar.

### The Launchpad

Everything on it does something.

- **Left half:** the mark and name; the headline, which says what the board holds ("Claude
  Code needs you.", "Two sessions at work.", "Pick up where you left off.", "What are we
  building?"); the tagline; the composer; the board.
- **The composer** ("Ask anything, or describe a task"): a field on an ink rule, and under it
  a row of words: the agent, the folder ("in terminal"), Attach, and Start with its key.
  Return starts the chosen agent in the chosen folder with the words as its first message
  (D-055). Attached files are named in the message by their paths; Okkutsu opens none.
- **The board** ("Sessions"): one row for every session that is open and every one that can
  be resumed, the ones that need the person first. Filters: All, Needs you, Open, Stopped.
  Return on the page does what the first row does.
- **Right half, from 1180 points wide:** a round window, drawn as a 1 px ring in the rule's
  grey, holding the figure: about 4,500 grains of the ink, 1 to 2 points each, on eleven
  tilted rings, about one in a hundred of them blue, fading out before the ring. It is the
  orbit of section 12 redrawn as a stippled figure, with the same behaviour and the same
  cost limits: ten drawings a second left alone, with the display only while something
  answers, still under reduced motion and when the window is not in front.
- Under the figure: a caption in the caption face ("Three agents on this Mac"), New
  workspace and Open folder with their keys, and the recent projects as a grid of cells
  under hairlines, each with its key.
- **Along the foot:** a rail with one column for each agent found, under a hairline. An
  agent with open sessions says how many and what they do, and its hairline carries the
  blue; one that is working shows the blue travelling along it. Picking a column opens that
  agent's start menu.
- Under 1180 points wide the page is one column with no figure, and scrolls if it must.

### The workspace, the Stage and a conversation

- The bar: project name, tabs as words, New session, then on the right the now-playing
  chip, Agents, Stage and Commands as words (icons once the window is under 1100 wide).
- The Stage column: the platform's name and the profile as words with chevrons; Float and
  Hide as words; an address row with back, forward, reload, the address on an underline in
  the caption face, and open-in-browser; the media; the title, and a caption line naming the
  site and that it plays in the Stage; Pause and Mute as words; Smart Focus's state.
- Back, forward and reload act on the Stage's own history. The address shown is always the
  host's (`StageController.currentURL`), never the page's own claim (D-045).
- A conversation is a transcript, not bubbles: the person's turns under a rule with a small
  "You" caption, the agent's as plain text, a permission request under a blue rule with its
  answers as words, the composer under an ink rule with Model, Attach and Send.

### Motion

Section 12's four rules stand unchanged. The curves are now the reference's: `cubic-bezier(0.22,
1, 0.36, 1)` for what arrives and changes, `cubic-bezier(0.65, 0, 0.35, 1)` where something
travels. Under the pointer 170 ms; a state changing 280 ms. Underlines and the blue lines grow
from their left end. Nothing new moves when nothing is happening.

### Not verified

Everything in this section was looked at in Chromium with a stand-in host, in both
appearances, at 1440 by 900 and narrower. How Hanken Grotesk's weight 470 and the 1 px
hairlines look in WebKit on a Mac display, and the native window's and floating Stage's
colours, are not verified until a Mac build is looked at (RELEASE-READINESS.md).
