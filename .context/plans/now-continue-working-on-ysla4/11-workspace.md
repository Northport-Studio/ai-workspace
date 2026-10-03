# Subplan: the workspace, reworked (main plan steps 55–60; todo 116–126)

This environment has no browser, so nothing visual can be looked at. The round therefore builds the
parts whose behaviour can be checked by typecheck, unit tests and reading, and leaves the large
layout redesigns (which need a designer's eye on screenshots) planned, with what was found:

## Built now
- **116** `BlockActionBar` gets icon quick actions (Expand, Open in Files / Explore, Ask AI, Delete) and a
  "…" overflow (`BlockAction.icon`, `.overflow`); the canvas opens the overflow as a `Menu`
  (`CanvasState.blockMenu`). Preview switch: `preview: false` on image/file blocks (model), "Hide
  preview" / "Show preview" in the overflow, one undo step; the block then shows `FileAttachmentBlock`.
- **117** Copy, cut and paste of blocks (`copy`/`cut`/`paste` events while the canvas has focus):
  `application/x-yard-blocks` (+ plain text) on the clipboard. Same workspace: every block kind except
  setup/chat log/project frames, notes with their text, groups with their children, offset by 24 px,
  one undo step. Another workspace: notes and links (their files would have to be copied: later).
- **118** (part) a file or image block shows its path (`FilePreviewBlock`/`FileAttachmentBlock` `path`).
  Not yet: a file dragged from a repository clone becoming an extracted-file block.
- **119** The toolbar: "Add ▾" (Note, Link, Repo, Group) and Upload, then Organize, Undo, Redo.
- **120** Select and Hand: pointer and hand icons.
- **124** (part) The Files and Git views get "← Canvas" in their header.

## Planned, not built in this round (todo stays `[ ]`)
- **121** list view, **122** groups as canvases, **123** the hub, **125** the project view without the
  split, **126** the health indicator and history popover: all are layout redesigns of the main
  surfaces that need screenshots to get right.
