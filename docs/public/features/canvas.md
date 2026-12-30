---
title: "Canvases"
slug: features/canvas
description: A project's canvases are boards of notes, pictures, files, links, repositories, specs, prototypes, stats and monitors, each block where you put it, shared live with everyone in the project.
section: How-to
group: Plan in docs
order: 1
updated: 2026-12-30
covers:
  - apps/web/src/routes/(app)/\[org\]/\[scope\]/canvas/**
  - apps/web/src/lib/canvas/**
  - packages/shared/ui/canvas/**
  - packages/shared/src/canvas/**
  - apps/web/src/lib/hotkey-match.ts
  - docker/box/yard-canvas.ts
---

A canvas is a board: paste reference files and pictures, drag things in, and
see them at a glance, each where you put it. Open **Canvas** from the app
list of a project; its address is `/<org>/<project>/canvas`. Every project
has a **Main canvas**, and can keep more canvases beside it. Docs are
written in the [Docs app](docs.md), and prototypes have [their own
app](prototypes.md).

## Canvases of a project {#canvas-page}

The head of the Canvas app shows the canvas's name, a **View only** badge
when you cannot change it, buttons for the project's other canvases, and
**All canvases**. The list (`?view=list`) shows the **Main canvas** ("The
project's own canvas") and every other one with who made it; **Open canvas**
goes back. `canvas/main` is the main canvas, `canvas/<id>` any other.

When the project's computer is off, the app says **The project's computer is
not on** and opens the canvas once it is back.

## The canvas {#canvas}

Everything on a canvas is a **block**: a note, a picture, a file, a link, a
repository, a spec, a prototype, a stat or a monitor. Everyone in the project
sees the same canvas, live.

**Canvas** and **List** switch how it is shown. The list is the same blocks
in sections that fold, with the same selection; a narrow window starts with
it.

### Adding blocks

**Add** (`Shift+A`) opens one menu of tiles, each with a sentence on what it
is:

| Tile | What it adds |
| --- | --- |
| **Note, upload or link** | A note (`N`); **Upload files** (`U`) and **Link** are under it. |
| **From the workspace** | What the project already has (uploads, notes, links and prototypes), linked here, not copied. Shown on canvases that gather. |
| **Repository** | A repository of the project (`Shift+R`). |
| **Prototype** | The agent mocks a change on your own pages; see [Prototypes](prototypes.md). |
| **Spec** | A document for one piece of work (see [Specs](#specs-on-a-canvas)). |
| **Stat** | A question asked of a database, kept as a number, graph or table; see [Stats](stats.md). |
| **Monitor** | A flow, cron monitor or environment, with **Flow**, **Cron monitor** and **Environment** under it; see [Monitors](monitors.md). |

You can also skip the menu:

- **Paste** a picture, a web address (it becomes a [link
  block](link-blocks.md)) or text (it becomes a [note](notes.md)).
- **Drop** files from your computer onto the canvas.
- **Right-click** an empty spot for the same kinds as **Add**, added where you
  clicked, plus Undo, Redo, Select all and Fit to screen.

New blocks are placed so they never cover another one.

### Select and Hand

- **Select** (`V`): drag a block to move it; drag on empty canvas to draw a
  box and select every block it touches.
- **Hand** (`H`): drag anywhere to pan.

In Select you can still pan by holding `Space`, dragging with the middle mouse
button, or scrolling. Click a block to select it; `Shift`+click adds or
removes one; `⌘/Ctrl+A` selects everything and `Esc` clears the selection.
Arrow keys nudge by 1 pixel, or 10 with `Shift`. Resize a block from any
corner or edge. Every change is one step for **Undo** (`⌘/Ctrl+Z`) and
**Redo** (`⌘/Ctrl+Shift+Z`).

### Zoom and pan

`⌘/Ctrl`+scroll or a pinch zooms around the pointer; `Shift`+scroll pans
sideways. When nothing is in view, a **Nothing in view** pill offers **Go to
nearest block** (`Shift+2`) and **Fit all** (`Shift+1`). `?` lists every key.

### The block's actions

Select a block and a bar of icons appears above it, such as **Expand** and
**Ask the agent**, with a **…** menu for the rest; right-clicking the block
opens the same menu. Depending on the block it has **Rename**, **Open in
Files**, **Open prototype**, **Open spec**, **Run now**, **Show preview** or
**Hide preview**, **Link to project**, **Show on sheet…**, **Ungroup** and,
last, **Delete…** (or **Remove from this canvas…**).

**Expand** (or a double-click, or `Enter`) opens the block in a large panel
over the canvas; `Esc` or a click outside puts it away.

`⌘/Ctrl+C`, `X` and `V` copy, cut and paste blocks. `Delete` or `Backspace`
asks first and names what goes; **Undo** brings it back.

### Specs on a canvas {#specs-on-a-canvas}

A **spec** is a block: a document for one piece of work. Click it to open the
whole spec in a panel along the right. The blocks it is about are its
**linked blocks**: press **Link a block** and then the block, or drag from the
handle on the spec's right edge. A spec is a draft until you press **Write
spec**; see [Projects and specs](projects-and-specs.md).

### Monitors on the canvas {#monitors-on-the-canvas}

A [monitor](monitors.md) block shows a flow, cron monitor or environment live.
A flow block shows its steps with how each went in the last run, **Run now**
and **Runs in**, the environment switcher; **Open editor** opens the flow. An
agent puts one there with `yard-canvas monitor <id>`. Deleting the block asks
whether to delete the monitor too; by default only the block goes.

### Archived blocks {#archived-blocks}

When every project that links a block is done, its badge reads **Done in
"…"** with the project's name; choose **Archive note** to put it away. While anything is
archived, the toolbar shows **Archived (N)**, where **Restore** puts a block
back.

### A block on more than one canvas {#gathers}

**Show on sheet…** shows the same block on another canvas, at a place and size
of its own; text written in a note shown this way changes it everywhere. If
the original is deleted, a **Removed** placeholder stays. **Turn off on this
sheet** hides such a block on one canvas only; **Show hidden** draws hidden
blocks, faded, so you can turn one back on.

## Working together

Each person's cursor shows with their name, in their own colour, and blocks
being dragged move for everyone before they are dropped. Once two or more
people have made blocks, each shows a dot in its maker's colour; **Show who
made what** (`Shift+W`) turns the markers off and on.

When the computer goes offline, a **Computer offline, read-only** pill shows
at the top; when only the connection lags, a **Connection lagging, read-only**
pill. You can still pan and zoom, but changes are refused until it is back.
Viewers always see the canvas read-only; see [Sharing and
roles](sharing-and-roles.md).
