---
title: The canvas
slug: features/canvas
description: Add, select, move and arrange blocks on a workspace's canvas, and what happens when the runner goes offline.
section: Features
order: 1
updated: 2026-10-08
covers:
  - apps/web/src/lib/canvas/**
  - packages/shared/ui/canvas/**
  - packages/shared/src/canvas/**
  - apps/web/src/lib/state/offline-edits.ts
---

Every workspace opens on its canvas: an open surface where you collect what a
task is about. Everything on it is a **block**: a note, an image, a file, a
link, a repository, a code excerpt, a group or a tree. Everyone in the workspace sees
the same canvas, live, with each other's pointers and selections.

## Adding blocks

The toolbar sits at the bottom left of the canvas.

- **Add** opens a menu: **Note**, **Link**, **Repository**, **Group** or **Tree**,
  and **Generate…** when a service that makes images or video is connected
  ([integrations](integrations.md#generate-on-the-canvas)).
- **Upload** picks files from your computer. Images become image blocks,
  everything else becomes a file block. A file can be at most 200 MB.
- **Organize…** tidies the canvas by type or into islands of nearby blocks,
  with a preview before anything moves.
- **Undo** and **Redo** name the step they take back, for example "Undo move".

You can also skip the toolbar:

- **Paste** an image, a web address (it becomes a [link block](link-blocks.md))
  or text (it becomes a [note](notes.md)).
- **Drop** files from your computer onto the canvas, or use **Add to canvas**
  on a row of the Files view (see [Files](files.md)).
- **Right-click** an empty spot on the canvas to add a note, a link, a
  repository, a group or a tree, or to upload files, right where you clicked. Several
  files fan out from that point. The same menu has Organize…, Undo, Redo,
  Select all and Fit to screen. On a read-only canvas the add entries are
  greyed out.

## Select and Hand

The switch at the top left sets what dragging does:

- **Select** (`V`): drag a block to move it; drag on empty canvas to draw a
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
node marked ↗ opens what it links to: a block of the canvas (selected and
shown), a file (in Files) or a sheet. Agents make trees from a Markdown
outline with `yard-canvas tree`, and update them by running it again.

Lines between blocks are **connectors**. An excerpt is always tied to its
repository's block; agents also connect blocks (`yard-canvas connect`), with
a label on the line, to show how they relate. A connector to a block inside a
group ends at the group, and it goes when either block is deleted.

New blocks are placed so they never cover another one. A canvas can also have
a **layout** (grid, column, rings around the middle, or a tree from its
connectors or groups), set by an agent with `yard-canvas layout`: the blocks
are arranged once, and new blocks, yours and the agent's, are placed the same
way from then on.

## Zoom and pan

The zoom control at the bottom right has **−**, the current percentage (click it to go back to
100%), **+** and **Fit**, which shows every block. `⌘/Ctrl`+scroll or a
trackpad pinch zooms around the pointer; `Shift`+scroll pans sideways. Zoom
goes from 25% to 200%.

Zoomed out below 50%, blocks show only their title, large enough to read, so
a full canvas stays legible from afar; a tree shows its top two levels, and
an image stays a picture.

When you have panned or zoomed away and no block is on screen, a **Nothing in
view** pill appears at the top. **Go to nearest block** (`Shift`+`2`) centres
the block nearest to where you were, at the same zoom unless it would not fit;
**Fit all** (`Shift`+`1`) is the same as **Fit**. Neither selects or changes a
block, and neither is an undo step.

Only the canvas zooms. In the signed-in app a pinch or `⌘/Ctrl`+scroll over
the header, a sidebar, the footer or a menu does not zoom the page, so the
frame always stays in place. The browser's own `⌘/Ctrl` `+` and `−` still
work.

## The block's actions

Select one block and a bar of icons appears above it, such as **Expand** (or
**Edit** on a note) and **Ask AI**, with a **…** menu for the rest.

**Expand** opens the block in a large panel over the canvas: a note to
write in, a file's full preview, a link's page, a group's contents or a
repository's explorer. Double-click or `Enter` does the same; **Close**,
`Esc` or a click outside the panel puts it away. The sidebars, the chat and
the footer stay usable while it is open. On a narrow screen the block takes
the whole canvas instead.

**Pin**, in the **…** menu, keeps a block in the agent's context for this
workspace and for new projects. A pinned block has a striped border and a
`PINNED` marker, selected or not; **Unpin** is in the same menu. **Link to
project ▾**, also there, puts the block into an existing project; dragging
blocks onto a project's row in the sidebar does the same.

## The selection bar

The bar centred at the bottom says what is selected (`SELECTION · 3 BLOCKS`).
With nothing selected, it reads `PINNED · N BLOCKS`: a new project or a chat
message then uses only the pinned blocks. It reads `NO SELECTION` when
nothing is pinned either.

- **Create spec →** starts a project from the selection. See
  [projects and specs](projects-and-specs.md).
- **Work →** starts a project that skips the spec: the agent goes
  straight to work. See
  [start without a spec](projects-and-specs.md#start-without-a-spec).

`⌘/Ctrl+G` puts two or more selected blocks in a
[group](groups-and-contexts.md). A project's canvas has no selection bar: a
project has one spec, and is closed when it is done.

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
`DONE IN "<project>"`. Press the badge and choose **Archive note** to put the
block away: it leaves the canvas at once, is unpinned, and is no longer part
of chat context or of new projects. The toast's **Undo** brings it back.

While anything is archived, the toolbar shows **Archived (N)**. It lists each
archived block with the project it was done in and when it was archived.
**Restore** puts the block back where it was. Viewers see the list but cannot
restore or archive.

## Sheets

A workspace canvas can have several **sheets**, like a spreadsheet: one for
Creative, one for Dev, one for Leadership. The tabs run along the bottom of
the canvas. The first one, **Canvas**, is the canvas the workspace always had.

- **+** adds a sheet. Double-click a tab to rename it; its **▾** menu moves
  it left or right, sets who can open it (**Access…**) and deletes it.
- Each sheet has its own blocks and its own pins. The chat and **Create
  spec** take their context from the sheet that is open.
- The open sheet is in the page's address, so a link opens that sheet.
- **Show on sheet…** in a block's **…** menu (or in the selection bar)
  shows the same block on another sheet, at a place and size of its own
  there, with a `FROM <SHEET>` marker. Text written in a note shown this way
  changes it on every sheet. Deleting it there only takes it off that sheet;
  if the original is deleted, a **Removed** placeholder stays until you
  delete it too.
- **Turn off on this sheet** hides such a block on one sheet only.
  **Show hidden** in the toolbar draws hidden blocks, faded, so you can turn
  one back on.
- A sheet can be limited to some people (see [Sharing and
  roles](sharing-and-roles.md#sheets)). A block of it shown on a sheet
  someone else can open reads **No access** to them, without its title.

Deleting a sheet removes it for everyone; its files stay in the workspace's
[history](history.md).

## Working together

Everyone on the canvas sees the others live:

- Each person's cursor glides with their name, in their own colour (the
  same as their avatar). Panning or zooming your view moves it with the
  canvas at once.
- While someone drags blocks, you see them move with the drag, before it is
  dropped. If their tab closes mid-drag, the blocks go back to where they
  were.
- Once two or more people have made blocks on a canvas, each block shows a
  dot in its maker's colour on its bottom-left corner. Hover or select it to
  see their name and an outline in that colour. **Show who made what** in
  the toolbar (`Shift+W`) turns the markers off and on (remembered per
  person). Blocks
  an agent made have no marker.

## When the runner is offline

The canvas lives on the workspace's runner. When the runner goes offline, or
the connection lags, a red **Runner offline · read-only** pill shows at the
top of the canvas. You can still look around, pan and zoom, but changes are
refused with a message until the runner is back.

Edits that were already on their way when the runner went are not lost. The
footer counts them as changes waiting for the runner. When it is back, Yard
applies them, says "Applied N changes made while the runner was away", and
offers **Undo** if you would rather not keep them.

The footer's right end shows one status for the workspace: **Healthy**,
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
CPU or memory set in Settings → Resources. A short spike does not count:
CPU is averaged over the last 30 seconds (one minute for containers). The
Runner tab names the cause, such as "High CPU" or "At its CPU limit", shows
the workspace's own use against its limits, and links to Settings →
Resources. It is a warning only: nothing becomes read-only. The workspace
list shows the same workspace as **busy** instead of **online**. Container
numbers need a runner on Docker, version 0.13.1 or later.

Viewers always see the canvas read-only. See
[sharing and roles](sharing-and-roles.md).
