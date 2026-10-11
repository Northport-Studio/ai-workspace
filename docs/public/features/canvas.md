---
title: The board
slug: features/canvas
description: Add, select, move and arrange blocks on a workspace's board, and what happens when the runner goes offline.
section: How-to
group: Plan on the board
order: 1
updated: 2026-10-11
covers:
  - apps/web/src/lib/canvas/**
  - packages/shared/ui/canvas/**
  - packages/shared/src/canvas/**
  - apps/web/src/lib/state/offline-edits.ts
---

Every workspace opens on its board: an open surface where you collect what a
task is about. Everything on it is a **block**: a note, an image, a file, a
link, a repository, a code excerpt, a group or a tree. Everyone in the workspace sees
the same board, live, with each other's pointers and selections.

## Adding blocks

The toolbar is one row above the board. It starts with the view tabs,
**Board**, **Files** and **Monitors** (keys `1` to `3`), then **Select** and **Hand**, then the tools, and
the zoom at its right end. On a phone the view tabs are icons and the row
keeps **Select**, **Hand**, **Add** and **…**; the other tools, zooming,
**Fit** and 100% are under **…**, and a pinch zooms.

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

**Add** → **Flow…** (or **Cron monitor…**, **Insight…**, **Environment…**)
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
trackpad pinch zooms around the pointer; `Shift`+scroll pans sideways. Zoom
goes from 25% to 200%.

Zoomed out below 50%, blocks show only their title, large enough to read, so
a full board stays legible from afar; a tree shows its top two levels, and
an image stays a picture.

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
repository's explorer. Double-click or `Enter` does the same; **Close**,
`Esc` or a click outside the panel puts it away. The left sidebar, the
chat and the footer stay usable while it is open. On a narrow screen the block takes
the whole board instead.

**Pin**, in the **…** menu, keeps a block in the agent's context for this
workspace and for new projects. A pinned block has a ring and a
**Pinned** tag, selected or not; **Unpin** is in the same menu. **Link to
project**, also there, puts the block into an existing project; dragging
blocks onto a project's row in the sidebar does the same.

## The selection bar

While blocks are selected, a bar at the bottom says how many ("3 blocks
selected"). It is centred on the board, or on the room left of the chat
while the chat lies over the board. With nothing selected there is no bar.
On a window narrower than 900px it is a strip across the bottom of the
board, above the chat. On a phone the strip is one row: the count, **…**
and **Start work**. Pin, Prototype, Frame and Create spec are at the top of
the **…** menu there.

- **Pin** makes the selection part of every chat message and every new
  project of the workspace. It reads **Unpin** when everything selected is
  pinned already.
- **Prototype** has the agent mock a change from the selection: a gallery
  of screens you review and refine. See [prototypes](prototypes.md).
- **Create spec** puts a spec block next to the selection, joined to each
  selected block by a thin line, and opens it. See Specs on the board below.
- **Start work** is the one primary button: it makes a project with the
  selection as its context and no spec, and asks only for one line of
  instructions. See
  [start without a spec](projects-and-specs.md#start-without-a-spec).
- **…** has what else the selection can do: **Frame** for two or more blocks
  (as `⌘/Ctrl+G` does, see [frames](groups-and-contexts.md)) and **Show on
  sheet**.

## Specs on the board

A **spec** is a block: a document for one piece of work, with text,
pictures and checklists. **Add**, then **Spec** puts an empty one on the
tab; **Create spec** on a selection makes one joined to the selected blocks.
A workspace can hold many, on any board and tab.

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
for Leadership. Their tabs are on the left of the bar under the board, like
the sheets of a spreadsheet, on the board, the Files view and every project
page; the chats are on the right of the same bar (see [chat](chat.md)). The
first one, **Board**, is the board the workspace always had. The sidebar's
**Workspace** row opens the board (or the Files view) that was open last.

- **+** adds a board. Double-click a tab to rename it; its menu moves it
  left or right, sets who can open it (**Access…**) and deletes it.
- A board's row in the sidebar has a **…** menu. **Change icon** there
  opens a grid of 24 icons; pick one and the board shows it in its row and
  on the collapsed sidebar, for everyone in the workspace. The first icon,
  **Board**, is the one every board starts with. Workspace owners and
  whoever made the board can change it, as they can rename it.
- Each board has its own blocks and its own pins. The chat and **Write
  spec** take their context from the board that is open.
- The open board is in the page's address, so a link opens that board.
- **Show on board…** in a block's **…** menu (or in the selection bar)
  shows the same block on another board, at a place and size of its own
  there, with a **From <board>** tag. Text written in a note shown this way
  changes it on every board. Deleting it there only takes it off that board;
  if the original is deleted, a **Removed** placeholder stays until you
  delete it too.
- **Turn off on this board** hides such a block on one board only.
  **Show hidden** in the toolbar draws hidden blocks, faded, so you can turn
  one back on.
- A board can be limited to some people (see [Sharing and
  roles](sharing-and-roles.md#boards)). A block of it shown on a board
  someone else can open reads **No access** to them, without its title.

Deleting a board removes it for everyone; its files stay in the workspace's
[history](history.md).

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
