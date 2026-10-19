---
title: Frames and contexts
slug: features/groups-and-contexts
description: Gather blocks into named frames on a canvas, nest them, and decide what an agent sees as context.
section: How-to
group: Plan in docs
order: 10
updated: 2026-10-19
covers:
  - apps/web/src/lib/canvas/frames.ts
  - apps/web/src/lib/canvas/blocks/Context.svelte
  - apps/web/src/lib/canvas/canvas.svelte.ts
  - apps/web/src/lib/canvas/ExpandOverlay.svelte
  - packages/shared/src/canvas/ops.ts
  - apps/web/src/lib/workspace/ChatSidebar.svelte
---
> **Docs gather work now.** In a doc, a group is a heading followed by a Cards block of what was in it (see [docs](canvas.md#docs)). Frames as described here are what a canvas has: the workspace's canvases (listed under **Canvases**), a project's canvas, and the workspace's docs shown as their old canvas (`?canvas=1`).

A **frame** gathers blocks that belong together, such as "UI rules" or
"Customer feedback", on the [canvas](canvas.md#canvas) itself, like a frame in Figma:
a thin border around the blocks, with its name and how many blocks it holds
just above its top-left corner. The blocks inside keep their own size and
their place; nothing lines them up, and adding one moves no other. They are
edited, selected and connected like any block, also to blocks outside the
frame. A frame is handy on its own, and it is a quick way to hand a whole
topic to an agent. Agents make frames too: when one puts several notes, code
excerpts and pictures on a canvas, it gathers each topic into a titled
frame. (Frames used to be called groups; the agent's tools still say group.)

## Making a frame

- Select the blocks and press `⌘/Ctrl+G`, or **Frame** under **More** over the work composer.
  A frame is drawn around them, where they are.
- Choose **Add** in the toolbar, then **Frame**, or press `⌘/Ctrl+G` with
  nothing selected, for an empty frame. Then drag blocks into it.

Either way the name field opens straight away: type a name and press
`Enter`. Framing is one step, so one Undo takes it back.

## Moving blocks in and out

- **Drag a block into a frame**: let go with its middle inside the frame and
  it is in it. While you drag, the frame's border turns dashed and it says
  **Drop to add to** its name.
- **Drag a block out of its frame** and let go outside it: it is out, on the
  canvas where you let go. The frame says **Drop to take it out of** its name.
- Moving a block inside its frame moves only that block. A frame grows to
  hold a block let go near its edge.

Nothing asks first: each move is one step, which Undo takes back. Projects
that linked a block keep the link when it moves in or out of a frame.

## Moving, resizing, renaming and ungrouping

- **Move**: drag the frame by its name or by its empty area. Everything in it
  moves along.
- **Resize**: select the frame and drag one of its corner grips or edges. It
  never gets smaller than the blocks it holds. **Fit to contents** in its bar
  (or a double-click on a grip) sizes it to its blocks, with a little room
  around them.
- A frame's bar shows its name and how many blocks it holds, then **Fit to
  contents**, **Ungroup**, **…** and **Make a spec**.
- A block linked to a project shows **In 1 project**, and so does every block
  in a frame that a project links.
- **Rename**: double-click the frame, or choose **Rename** from its **…**
  menu. `Esc` keeps the old name.
- **Ungroup**: press `⌘/Ctrl+Shift+G` with the frame selected, or choose
  **Ungroup**. The frame goes; its blocks stay exactly where they are, and
  stay selected.

Deleting a frame deletes what is inside it. Yard says how many blocks go
before you confirm.

Monitor blocks (flows, cron monitors, insights and environments, see
[the canvas](canvas.md#monitors-on-the-canvas)) are blocks like any other: they
join, leave and move with frames, so you can frame "Production checks"
yourself. A frame means nothing to a monitor: a flow's environment is set only
by its switcher or a connector, and framing an environment with its flows
(`⌘/Ctrl+G`) keeps the connectors between them. Deleting a frame with monitor
blocks in it removes the blocks, not the monitors, unless you choose so.

## Frames inside frames

A frame can hold another frame: drag one into another, or select frames and
press `⌘/Ctrl+G`. A frame can never go inside itself or one of its own
blocks. Groups made before frames open as frames, with their blocks inside
them; nothing has to be converted.

## A project's own context

Each project has its own context, in its **Context** tab, beside the
workspace's docs and canvases. Blocks you link into a project appear there, and blocks made there can be taken back
into the workspace. See [projects and specs](projects-and-specs.md).

## What an agent sees as context

Agents work from context: the blocks you point them at.

- **Your selection.** Select blocks and the chat's context line and
  the [work composer](canvas.md#work-composer) use them: they show as its
  chips. A selected frame brings everything inside it.
- **Nothing selected.** On the workspace's docs and canvases only the pinned blocks are
  the chat's context, and work you start goes with them alone: the work
  composer says **and N pinned** after its chips. In a project, everything linked to it is. For the
  chat, you can choose the other for your account: the whole workspace on
  its docs and canvases, or only the pinned blocks in a project
  ([account preferences](account-preferences.md#default-context)).
- **Pinned blocks.** **Pin** a block from its **…** menu, and it is always
  part of the agent's context in this workspace and of every new project.
  Pinned blocks have a ring and a **Pinned** tag on the canvas.
  An archived block is never context, even if it was pinned.

See [chat](chat.md) for how context shows in a conversation, and
[pointing agents](../tutorials/pointing-agents.md) for a walkthrough.

## Not available yet

Frames belong to one canvas. Contexts shared across an entire organization,
such as a "Branding" set every workspace can use, are planned but not built
yet.
