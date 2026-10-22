---
title: Canvas basics
slug: tutorials/canvas-basics
description: A five-minute tour of a canvas: add blocks, select them, group them and move around, with a demo to try on this page.
section: Tutorials
order: 1
updated: 2026-10-22
covers:
  - apps/web/src/lib/canvas/gestures.ts
  - apps/web/src/lib/canvas/canvas.svelte.ts
  - apps/web/src/lib/canvas/toolbar.svelte.ts
  - apps/web/src/lib/canvas/snap.ts
  - apps/web/src/lib/docs/demos/canvas-select.svelte.ts
---
> Most work is gathered in docs: start with [Docs, prototypes and canvases](../features/canvas.md). This tutorial is about canvases: the ones listed under **Canvases** in the sidebar, and the one a project keeps.

This tutorial covers what you do on a canvas most: put things on it, pick
some of them, and gather them into a group.

## 1. Put something on the canvas

The quickest ways to add a block:

- **Paste.** A screenshot becomes an image block, a URL becomes a link
  with a preview, and plain text becomes a note.
- **Drop.** Drag files from your computer onto the canvas: images, PDFs,
  spreadsheets, anything. They upload into the workspace.
- **The toolbar.** In the row above the canvas, the **Add** menu
  (`Shift+A`) adds a note, upload or link (a note is `N`, files `U`), a
  repository, a prototype, a spec, a stat or a monitor, and under them a
  frame or a tree; the row also tidies the canvas (`Shift+O`), undoes and
  redoes, and opens the canvas settings. Hover a button to see its key; `?`
  lists them all.
- **Right-click.** Right-click an empty spot for the same entries as
  **Add**. The block lands where you clicked. Right-click a block for
  everything it offers.

Blocks can be grabbed anywhere to move them and resized from their corners
and edges. While you drag, guide lines show when a block lines up with
another one's edge or centre, and it snaps there; hold `Alt` to place it
freely. Grid and snapping can be turned off in the canvas settings.

## 2. Select

Try it in the demo below. It runs on sample data, so nothing you do is
saved.

```demo canvas-select
```

- **Click** a block to select it.
- **Shift-click** another to add it to the selection (and again to take it
  out).
- **Drag** across empty canvas to box-select everything inside.
- `Esc` clears the selection; `⌘/Ctrl+A` selects everything.

With blocks selected, the [work composer](../features/canvas.md#work-composer)
comes up at the bottom centre, with the selection as its chips: say what
should happen and start the work from there; see [your first
project](first-project.md). `R` opens it with nothing selected.

## 3. Frame

Select two or more blocks and choose **Frame** under **More** over the
work composer, or press `⌘/Ctrl+G`. A named frame is drawn around them, where they are. A frame
moves with everything in it, takes blocks dragged into it and lets go of
blocks dragged out, and goes to an agent as one piece of context.
`⌘/Ctrl+Shift+G` ungroups it again. More in [frames and
contexts](../features/groups-and-contexts.md).

## 4. Move around

- Press `H` for the hand and drag the canvas, or hold `Space` and drag in
  any mode. `V` goes back to selecting.
- Scroll to pan; `⌘/Ctrl` + scroll or a pinch zooms.
- On a phone or a tablet, drag with one finger to pan and pinch to zoom.
  A tap selects a block and a drag on the selected block moves it. Hold a
  finger still on empty canvas, then drag, to select several; hold it on a
  block for its menu. On a phone the toolbar keeps **Add** and **…**;
  the other tools are under **…**.
- `Enter` opens the selected block: a note to write in, a group, a picture.
- Each canvas and project opens where you last left it on this
  browser. If nothing would be in view there any more, it opens fitted
  around all its blocks.

Every key is listed on the [hotkeys](../reference/hotkeys.md) page.

## 5. More canvases

A workspace can have several canvases, each a page of its own listed under
**Canvases** in the sidebar; **+** there adds one, and the **⋯** beside a
canvas's name renames it, sets who may open it or deletes it. A canvas
gathers: a note, an upload or a link added to it is kept in the workspace
and shown on the canvas, and **Add → From the workspace** shows what the
workspace already has. The chat takes its context from the canvas that is
open. **Show on sheet** in a block's menu puts the same block on another
canvas at a place of its own, where it can also be turned off. More in [a
canvas is a page of its own](../features/canvas.md#canvas-page), [what a
canvas gathers](../features/canvas.md#gathers) and [sharing and
roles](../features/sharing-and-roles.md#canvases-and-docs).

## Next

- [The canvas](../features/canvas.md#canvas) in full.
- [Pointing an agent at blocks](pointing-agents.md).
