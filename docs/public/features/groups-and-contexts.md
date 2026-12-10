---
title: Canvas and context
slug: features/groups-and-contexts
description: Gather things on the workspace's canvas and decide what an agent sees as context.
section: How-to
group: Plan in docs
order: 10
updated: 2026-12-09
covers:
  - packages/shared/src/entity/resolve.ts
  - apps/web/src/lib/canvas/canvas.svelte.ts
  - apps/web/src/lib/canvas/ExpandOverlay.svelte
  - packages/shared/src/canvas/ops.ts
  - apps/web/src/lib/chat/ChatPanel.svelte
---

Trees and automatic layouts are gone from canvases. The workspace's
**canvas** is a quick group of things that sit where you put them. A frame or
group from before keeps its blocks where they were; a tree became a note that
holds its outline. Extra canvases beside the workspace's own (once called
sheets) are gone.

## Gathering on the canvas

Paste files, images, links and text onto the workspace's canvas, or drag any
resource in from the sidebar, a tab or a chat. Agents add to it with
`yard-canvas`. See [the canvas](canvas.md#canvas).

## A project's own context

Each project keeps what it was given in its **Context** tab. Blocks you link
into a project appear there, and blocks made there can be taken back into the
workspace with **Take into workspace**. See
[projects and specs](projects-and-specs.md).

## What an agent sees as context

Agents work from context: what you point them at.

- **Your selection.** Select blocks on a canvas and the chat's context line and
  the [work composer](canvas.md#work-composer) use them: they show as its
  chips.
- **Nothing selected.** On the workspace's docs and canvas the chat gets your
  message alone, and work you start goes from its instructions alone. In a
  project, everything linked to it is the context. For the chat, you can
  choose the other for your account: the whole workspace on its docs and
  canvas, or only the spec in a project
  ([account preferences](account-preferences.md#default-context)).
- An archived block is never context, even when it is selected.

See [chat](chat.md) for how context shows in a conversation, and
[pointing agents](../tutorials/pointing-agents.md) for a walkthrough.

## Not available yet

Contexts shared across an entire organization, such as a "Branding" set every
workspace can use, are planned but not built yet.
