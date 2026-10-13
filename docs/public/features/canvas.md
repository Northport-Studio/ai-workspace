---
title: The board
slug: features/canvas
description: Add, select, move and arrange blocks on a workspace's board, and what happens when the runner goes offline.
section: How-to
group: Plan on the board
order: 1
updated: 2026-10-13
covers:
  - apps/web/src/lib/canvas/**
  - packages/shared/ui/canvas/**
  - packages/shared/src/canvas/**
  - apps/web/src/lib/state/offline-edits.ts
  - packages/shared/ui/app/RequestField.svelte
  - apps/web/src/lib/workspace/request.svelte.ts
  - apps/web/src/lib/workspace/RequestFieldHost.svelte
  - apps/web/src/lib/workspace/ContextPickerDialog.svelte
  - apps/web/src/lib/workspace/context-picker.svelte.ts
---

A workspace's board is an open surface where you collect what a task is
about. The boards are listed in the sidebar, under **Home**. Everything on it is a **block**: a note, an image, a file, a
link, a repository, a code excerpt, a group or a tree. Everyone in the workspace sees
the same board, live, with each other's pointers and selections.

## Adding blocks

There is one row above the board. It starts with the board's
[tabs](#board-tabs), then **Select** and **Hand**, the tools, the
**Canvas** and **List** switch, and the zoom at its right end. On a phone the
tabs are a row of their own above it, and the tool row keeps **Select**,
**Hand**, **Add** and **…**; the other tools, zooming, **Fit** and 100% are
under **…**, and a pinch zooms. The keys `1` to `4` go to Home, the board,
Projects and Monitors.

- **Add** opens one menu of tiles, each with a sentence on what it is:
  **Note, upload or link** (a note with `N`; **Upload files** with `U` and
  **Link** are under it), **Repository** (`Shift+R`), **Spec** (see Specs on
  the board below) and **Monitor**, with **Flow**, **Cron monitor** and
  **Environment** under it (see Monitors on the board below). Under the
  tiles are **Frame** (`⌘/Ctrl+G`) and **Tree**. `Shift+A` opens the menu.
  **Upload files** picks files from your computer. Images become image
  blocks, everything else becomes a file block. A file can be at most 200 MB.
- **Organize…** tidies the board by type or into islands of nearby blocks,
  with a preview before anything moves.
- **Undo** and **Redo** name the step they take back, for example "Undo move".

You can also skip the toolbar:

- **Paste** an image, a web address (it becomes a [link block](link-blocks.md))
  or text (it becomes a [note](notes.md)).
- **Drop** files from your computer onto the board, or use **Add to board**
  on a row of the Files view (see [Files](files.md)).
- **Right-click** an empty spot on the board for the same kinds as
  **Add**, as a plain menu, adding right where you clicked. Several
  files fan out from that point. The same menu has Organize…, Undo, Redo,
  Select all and Fit to screen. On a read-only board the add entries are
  greyed out. Right-clicking a block selects it and opens its own menu
  instead (see The block's actions below).

## Select and Hand

The switch at the top left sets what dragging does:

- **Select** (`V`): drag a block to move it; drag on empty board to draw a
  box and select every block it touches.
- **Hand** (`H`): drag anywhere to pan.

In Select mode you can still pan by holding `Space`, dragging with the middle
mouse button, or scrolling.

## Selecting, moving and resizing

- Click a block to select it. `Shift`+click adds or removes a block.
  `⌘/Ctrl+A` selects everything; `Esc` clears the selection.
- Drag a block from anywhere on it to move it, with the rest of the
  selection.
- Arrow keys nudge the selection by 1 pixel, or 10 with `Shift`.
- Resize a block from any corner or edge. Each kind of block has a minimum
  size.

Every change is one step for **Undo** (`⌘/Ctrl+Z`) and **Redo**
(`⌘/Ctrl+Shift+Z`, or `Ctrl+Y`).

## Trees and connectors

A **tree** block shows a hierarchy as an outline: a plan, a breakdown, a map
of a codebase. Each top-level branch has its own colour down to its leaves.
The arrow beside a branch folds it (with the number of nodes folded away) or
unfolds it; that is stored on the block, so everyone sees the same outline. A
node with a link opens what it links to: a block of the board (selected and
shown), a file (in Files) or another board. Agents make trees from a Markdown
outline with `yard-canvas tree`, and update them by running it again.

A workspace's [monitors](monitors.md) can sit on the board too: a **flow**, a **cron
monitor**, an **insight board** or an **environment**, each a block showing
that monitor. An agent puts one there with `yard-canvas monitor <id>` (the
monitor's id, such as `flw_…`, `cmon_…`, `ibrd_…` or `menv_…`); asked again
for the same monitor, it answers the block already there. A connector from an
environment block to a flow block (`yard-canvas connect`) sets that flow's
environment. A block whose monitor no longer exists shows as missing.

## Monitors on the board

**Add**, then **Flow…** (or **Cron monitor…**, **Insight…**, **Environment…**)
asks which of the workspace's monitors to show, or for the name of a new one,
which it creates. An insight board needs a connected database first.

- A **flow** block shows its steps as a pipeline with how each went in the
  last run, what failed in a sentence, the last runs as bars, **Run now** and
  **Runs in**, the environment switcher. While a run is under way its steps
  turn as they finish, for everyone looking. **Open editor** (or a
  double-click) opens the flow in the Monitors view.
- An **environment** block edits that environment's variables in place;
  a secret shows as set, with a button to replace it, never its value.
- A **cron monitor** block shows its status, schedule, last ping and recent
  executions; an **insight** block shows the board's first card.

A flow's environment is set by its switcher or by a connector from an
environment block to the flow block: drawing one (an agent's `yard-canvas
connect`) sets it, and the switcher redraws the connector to match.
Deleting a monitor block asks whether to delete the monitor too; by default
only the block goes and the monitor keeps running.

Lines between blocks are **connectors**. An excerpt is always tied to its
repository's block; agents also connect blocks (`yard-canvas connect`), with
a label on the line, to show how they relate. A connector to a block inside a
group ends at the group, and it goes when either block is deleted.

New blocks are placed so they never cover another one. A board can also have
a **layout** (grid, column, rings around the middle, or a tree from its
connectors or groups), set by an agent with `yard-canvas layout`: the blocks
are arranged once, and new blocks, yours and the agent's, are placed the same
way from then on.

## Zoom and pan

The zoom control at the right end of the toolbar row has **−**, the current percentage (click it to go back to
100%), **+** and **Fit**, which shows every block. `⌘/Ctrl`+scroll or a
trackpad pinch zooms around the pointer, about 15% per notch of a mouse wheel; `Shift`+scroll pans sideways. Zoom
goes from 25% to 200%.

Blocks keep showing their content at every zoom, down to 25%: they get smaller, never replaced by their title.

When you have panned or zoomed away and no block is on screen, a **Nothing in
view** pill appears at the top. **Go to nearest block** (`Shift`+`2`) centres
the block nearest to where you were, at the same zoom unless it would not fit;
**Fit all** (`Shift`+`1`) is the same as **Fit**. Neither selects or changes a
block, and neither is an undo step.

Only the board zooms. In the signed-in app a pinch or `⌘/Ctrl`+scroll over
the top bar, a sidebar, the footer or a menu does not zoom the page, so the
frame always stays in place. The browser's own `⌘/Ctrl` `+` and `−` still
work.

## The block's actions

Select one block and a bar of icons appears above it, such as **Expand** (or
**Edit** on a note) and **Ask the agent**, with a **…** menu for the rest.
The **…** menu lists everything the block offers, the bar's actions first and
**Delete…** last; right-clicking the block opens the same menu where you
clicked.

**Expand** opens the block in a large panel over the board: a note to
write in, a file's full preview, a link's page, a group's contents or a
repository's explorer. Double-click or `Enter` does the same, and so does
the expand button in a block's bottom-right corner, shown while you point at
the block (always there on a touch screen); **Close**,
`Esc` or a click outside the panel puts it away. The left sidebar, the
chat and the footer stay usable while it is open. On a narrow screen the block takes
the whole board instead.

**Pin**, in the **…** menu, keeps a block in the agent's context for this
workspace and for new projects. A pinned block has a ring and a
**Pinned** tag, selected or not; **Unpin** is in the same menu. **Link to
project**, also there, puts the block into an existing project.

## The request field {#the-request-field}

While blocks are selected, a field stands at the bottom of the board. It is
the same field as on Home: you say what you want, and choose what comes
back. It is centred on the board; on a window narrower than 900px it is a
strip across the bottom of the board, above the chat button. Press `R` to
open it with nothing selected; its **×**, or `Esc` in the empty field, puts
it away again. Viewers do not get it.

- **Context** lists the selected blocks as chips, each with its kind and
  title. Remove a chip with its **×** and that block is deselected. "and 2
  pinned" after the chips says how many pinned blocks go along, as they do
  with every chat and every new project.
- **Edit context** opens the picker (below) to add blocks from other tabs
  and boards, or to leave pinned ones out of this request.
- **Attach** uploads a file for this request only. It is not put on a
  board.
- The text field takes what you want, in your own words.
- Under it you choose what you get, with one sentence on each:
  - **Work now**: for a fix or a small change. An agent starts at once in
    its own project and branch. See
    [start without a spec](projects-and-specs.md#start-without-a-spec).
  - **Write a spec**: for a larger task. You get a plan to edit before any
    code is written. See
    [the spec page](projects-and-specs.md#the-spec-page).
  - **Prototype**: for something new. You get screens to review and comment
    on, as a block on this tab. See [prototypes](prototypes.md).
  - **Investigate**: for a question. The answer is posted on a board tab of
    its own, with a chat. See [investigations](investigations.md).
  - **Ask in chat**: for a quick question. Your own board chat opens with
    the selected blocks as its context, and what you typed is sent there. With
    nothing typed, the chat opens ready for you to write.
- The model button chooses the agent and model for this request, and the
  microphone dictates into the text.
- The one filled button follows the choice: **Start work**, **Write spec**,
  **Build prototype**, **Investigate** or **Ask in chat**. `⌘/Ctrl+Enter`
  presses it. It needs some text, except for **Ask in chat**. There is no dialog after it: you land on the project, the
  spec, the prototype block or the investigation's tab.

When the runner is offline, the field says so and nothing can be started.

Over the field, at the right, a line says how many blocks are selected, with
**More** for what else the selection can do:

- **Pin** makes the selection part of every chat message and every new
  project of the workspace. It reads **Unpin** when everything selected is
  pinned already.
- **Frame** puts two or more blocks into a frame (as `⌘/Ctrl+G` does, see
  [frames](groups-and-contexts.md)).
- **Show on sheet** shows the selection on another tab.
- **Draft monitors**, when only repositories are selected, has the agent
  draft checks from them. See [monitors](monitors.md#drafts).

### Edit context: the picker {#context-picker}

**Edit context** opens **Context for this request**, a dialog with two
sides.

- Left, **Boards**: every board, with how many of its blocks you have chosen
  ("2 selected"). Under them, **Whole things**: **Pinned blocks**,
  **Repositories**, **Monitors** and **Insights**. Each lists every block of
  that kind from every tab, with the board it is on, as a row with a
  checkbox.
- Right: the tabs of the chosen board, and the open tab as it is now, small
  and read-only. Click a block to choose it, or drag a box around several.
  **Select all N** takes every block of the tab, and reads **Clear these**
  once they are all chosen. Scroll to pan, and use the zoom buttons or
  **Fit** at the bottom right. A frame is chosen whole.
- The foot lists what is **In context** as chips, each with an **×**, then
  **Cancel** and **Use N blocks**.

Blocks can come from several boards and tabs in one request. A pinned block
you remove here is left out of this request only; it stays pinned.

The same picker adds blocks to a project (**Add from a board** on its
page): blocks already in the project are faded and marked **In project**.

## Specs on the board

A **spec** is a block: a document for one piece of work, with text,
pictures and checklists. **Add**, then **Spec** puts an empty one on the
tab. A workspace can hold many, on any board and tab. To have the agent
write the spec for you, use **Write a spec** in the
[request field](#the-request-field) instead.

The block shows the spec's title, its first paragraph and first picture, a
count ("3 linked blocks, 4 criteria, 1 image") and its state. Click it to
open the whole spec in a panel along the right of the board (the whole
board on a narrow window). There every part of the text is edited in place;
pictures you paste or drop in are uploaded and shown; `[ ]` starts a
checklist item. What you write is saved on the board as the block's
Markdown file, `canvas/<id>.md`.

The blocks a spec is about are its **linked blocks**: thin lines on the
board, without arrow or label, and chips under the text in the panel.
Press a chip to show that block; its **x** unlinks it. To link another,
press **Link a block** and then the block, or drag from the small handle on
the spec block's right edge to it.

A spec is a draft until you press **Write spec**, on the block or in its
panel. Nothing exists on the runner before that: no project, no branch. See
[projects and specs](projects-and-specs.md#create-a-spec) for what happens
then.

## Copying and deleting

`⌘/Ctrl+C`, `⌘/Ctrl+X` and `⌘/Ctrl+V` copy, cut and paste selected blocks.
Into another workspace only notes, links and groups come along; a message
says what was left out.

To delete, press `Delete` or `Backspace`, or choose **Delete…** from the
block's **…** menu. Yard asks first and names what goes, including what is
inside a group. Undo brings it back, and the [history](history.md) keeps every
saved version.

## Archived blocks

When every project that links a block is done, its badge reads
**Done in "<project>"**. Press the badge and choose **Archive note** to put the
block away: it leaves the board at once, is unpinned, and is no longer part
of chat context or of new projects. The toast's **Undo** brings it back.

While anything is archived, the toolbar shows **Archived (N)**. It lists each
archived block with the project it was done in and when it was archived.
**Restore** puts the block back where it was. Viewers see the list but cannot
restore or archive.

## Board tabs

A workspace can have several **boards**: one for Creative, one for Dev, one
for Leadership. The boards are rows of the sidebar, under **Boards**, each
with the number of its tabs; **+** beside the heading adds one, and a
board's menu renames, moves or deletes it and sets who can open it
(**Access**). A lock marks a board only some people can open. The first one, **Board**, is the
board the workspace always had.

**Change icon** in a board's menu opens a grid of 24 icons; pick one and the
board shows it in its row and on the collapsed sidebar, for everyone in the
workspace. The first icon, **Board**, is the one every board starts with.
Workspace owners and whoever made the board can change it, as they can
rename it.

A board has **tabs**, like the sheets of a spreadsheet. They are at the left
of the row above the board.

- **+** adds a tab. Double-click a tab to rename it; its menu moves it
  left or right and deletes it.
- A search icon marks an
  [investigation](investigations.md)'s tab; an investigation is also a row
  under its board in the sidebar.
- **Find on all boards** at the right of the tabs searches every board.
- Each tab has its own blocks and its own pins. The chat and the request
  field take their context from the tab that is open.
- The open tab is in the page's address, so a link opens that tab.
- **Canvas** and **List** switch how the tab is shown. The list is the same
  blocks in sections that fold (Specs, Prototypes, Repositories, Groups,
  Notes and files, Links, Stats, Monitors), with the same selection. It is
  what a window narrower than 900px starts with.
- **Show on sheet** in a block's **…** menu (or in **More** over the request
  field) shows the same block on another tab, at a place and size of its own
  there, with a **From <board>** tag. Text written in a note shown this way
  changes it everywhere. Deleting it there only takes it off that tab;
  if the original is deleted, a **Removed** placeholder stays until you
  delete it too.
- **Turn off on this board** hides such a block on one tab only.
  **Show hidden** in the toolbar draws hidden blocks, faded, so you can turn
  one back on.
- A board can be limited to some people, with all its tabs (see [Sharing
  and roles](sharing-and-roles.md#boards)); a tab has no access of its own.
  A block of such a board shown on a tab someone else can open reads **No
  access** to them, without its title.

Under the places, the sidebar lists what is **On this tab** as a tree. A
click selects that block and brings it into view.

Deleting a tab or a board removes it for everyone; its files stay in the
workspace's [history](history.md).

## Docs and the library {#docs}

A board can keep **docs** instead of a canvas: pages that grow downwards,
with the board's blocks shown in them by id, one at full width or several as
cards. Moving a board to docs is done once for everyone: each tab becomes a
doc named after it (the first board's first tab is **Main**), and every
block joins the board's **library**, filed by kind and by folder. What
people drop onto the board and nobody filed yet waits in **Uploads**. The
runner keeps each doc as `docs/<slug>.md`, and a filed picture or file under
`files/<folder>/`.

An untitled doc is offered three short names, suggested by your own agent
account from its first words; the first one is applied after five minutes
if nobody picks one.

Agents file things by the board's **filing rules** (Markdown in the board's
settings; a default set applies until someone edits them): `yard-canvas
file <path|block> --folder <folder>` files a block (a file the agent wrote
becomes a block first), `yard-canvas place <block> --doc <doc> [--after
"<heading>"]` shows it in a doc, and `yard-canvas docs` lists the docs and
folders. On a board that keeps docs, `yard-canvas size`, `move`, `connect`
and `layout` answer that boards have no canvas; a project's canvas keeps
them. A reply whose turn filed something lists what went where.

## Working together

Everyone on the board sees the others live:

- Each person's cursor glides with their name, in their own colour (the
  same as their avatar). Panning or zooming your view moves it with the
  board at once.
- While someone drags blocks, you see them move with the drag, before it is
  dropped. If their tab closes mid-drag, the blocks go back to where they
  were.
- Once two or more people have made blocks on a board, each block shows a
  dot in its maker's colour on its bottom-left corner. Hover or select it to
  see their name and an outline in that colour. **Show who made what** in
  the toolbar (`Shift+W`) turns the markers off and on (remembered per
  person). Blocks
  an agent made have no marker.

## When the runner is offline

The board lives on the workspace's runner. When the runner goes offline, or
the connection lags, a red **Runner offline, read-only** pill shows at the
top of the board. You can still look around, pan and zoom, but changes are
refused with a message until the runner is back.

Edits that were already on their way when the runner went are not lost. The
footer counts them as changes waiting for the runner. When it is back, Yard
applies them, says "Applied N changes made while the runner was away", and
offers **Undo** if you would rather not keep them.

The footer's right end shows one status for the workspace: **Connected**,
**Under load**, **Lagging**, **Runner offline** or **Not set up**. Click it for the details:
**Connection** (how long a round trip to the API and on to the runner takes,
when the last reply came, and the recent round trips), **Runner** (online or
offline, whether the workspace is read-only, and how busy the runner's
machine is: CPU, memory and the disk the workspaces are on, with a warning
from 75% and "near limit" from 90%; runners older than 0.8.1 do not report
this) and **Storage** (whether
the workspace is saved to storage, and when it last was).

**Under load** (amber) means the workspace is close to a limit while the
connection is fine: the runner's machine is at 90% or more of its CPU,
memory or disk, or one of the workspace's containers uses 90% or more of the
CPU or memory set under Settings, Resources. A short spike does not count:
CPU is averaged over the last 30 seconds (one minute for containers). The
Runner tab names the cause, such as "High CPU" or "At its CPU limit", shows
the workspace's own use against its limits, and links to Resources
in the settings. It is a warning only: nothing becomes read-only. The workspace
list shows the same workspace as **Busy** instead of **Online**. Container
numbers need a runner on Docker, version 0.13.1 or later.

Viewers always see the board read-only. See
[sharing and roles](sharing-and-roles.md).
