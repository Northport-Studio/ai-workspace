---
title: Canvas and context
slug: features/groups-and-contexts
description: Gather things on a project's canvas and decide what an agent sees as context.
section: How-to
group: Plan in docs
order: 10
updated: 2026-12-30
covers:
  - packages/shared/src/entity/resolve.ts
  - apps/web/src/lib/canvas/canvas.svelte.ts
  - apps/web/src/lib/canvas/canvas-moves.svelte.ts
  - apps/web/src/lib/canvas/ExpandOverlay.svelte
  - packages/shared/src/canvas/ops.ts
  - apps/web/src/lib/chat/ChatPanel.svelte
  - apps/web/src/lib/items/**
---

A project's **canvas** (`/<org>/<project>/canvas`) is a quick group of
things that sit where you put them. Trees and automatic layouts are gone from
canvases: a frame or group from before keeps its blocks where they were, and
a tree became a note that holds its outline.

## Gathering on the canvas

Paste files, images, links and text onto the canvas, or drag anything in
from the sidebar, a list or a chat. Agents add to it with `yard-canvas`. See
[the canvas](canvas.md).

## An item's own context

Each item keeps what it was given under **More**, **Context** on its page.
Blocks you link to an item appear there, and blocks made there can be taken
back into the project with **Take into workspace**. See [items](items.md).

## What an agent sees as context

Agents work from context: what you point them at.

- **Your selection.** Select blocks on a canvas and the chat's context line
  and the composer use them: they show as its chips. See
  [start from a selection](start-from-a-selection.md).
- **Nothing selected.** On the project's docs and canvas the chat gets your
  message alone, and work you start goes from its instructions alone. On an
  item, everything linked to it is the context. For the chat, you can choose
  the other for your account: the whole project on its docs and canvas, or
  only the plan on an item
  ([account preferences](account-preferences.md#default-context)).
- An archived block is never context, even when it is selected.

See [chat](chat.md) for how context shows in a conversation,
[what the AI gets](../context/what-the-ai-gets.md), and
[pointing agents](../tutorials/pointing-agents.md) for a walkthrough.

## Not available yet

Contexts shared across an entire organization, such as a "Branding" set every
project can use, are planned but not built yet.
