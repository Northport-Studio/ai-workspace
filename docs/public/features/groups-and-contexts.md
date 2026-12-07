---
title: Sheets and context
slug: features/groups-and-contexts
description: Gather things on a sheet, hand a whole sheet to an agent, and decide what an agent sees as context.
section: How-to
group: Plan in docs
order: 10
updated: 2026-12-07
covers:
  - packages/shared/src/entity/resolve.ts
  - apps/web/src/lib/canvas/canvas.svelte.ts
  - apps/web/src/lib/canvas/ExpandOverlay.svelte
  - packages/shared/src/canvas/ops.ts
  - apps/web/src/lib/chat/ChatPanel.svelte
---

Frames, trees and automatic layouts are gone from canvases. A **sheet** does
that job now: a quick group of things that sit where you put them. A frame or
group from before keeps its blocks where they were; a tree became a note that
holds its outline.

## Gathering on a sheet

A sheet is listed on **Everything** (filter **Sheets**), and under **Recents**
in the sidebar once opened; it opens in a tab. Paste files, images, links and
text onto it, or drag any resource in from the sidebar, a tab or a chat. Agents add to it with `yard-canvas`. See
[sheets](canvas.md#canvas).

## Handing a sheet to an agent

A sheet is a resource itself, so it can be dragged onto a chat, a project, a
draft or a tab, and it can hold another sheet. Giving one to an agent gives
everything in it, each thing once:

- Sheets that hold each other end without trouble.
- Following stops at depth 10. What was cut off is listed with the reason, in
  the draft's Attached list.

## A project's own context

Each project keeps what it was given in its **Context** tab. Blocks you link
into a project appear there, and blocks made there can be taken back into the
workspace with **Take into workspace**. See
[projects and specs](projects-and-specs.md).

## What an agent sees as context

Agents work from context: what you point them at.

- **Your selection.** Select blocks on a sheet and the chat's context line and
  the [work composer](canvas.md#work-composer) use them: they show as its
  chips.
- **Nothing selected.** On the workspace's docs and sheets the chat gets your
  message alone, and work you start goes from its instructions alone. In a
  project, everything linked to it is the context. For the chat, you can
  choose the other for your account: the whole workspace on its docs and
  sheets, or only the spec in a project
  ([account preferences](account-preferences.md#default-context)).
- An archived block is never context, even when it is selected.

See [chat](chat.md) for how context shows in a conversation, and
[pointing agents](../tutorials/pointing-agents.md) for a walkthrough.

## Not available yet

Contexts shared across an entire organization, such as a "Branding" set every
workspace can use, are planned but not built yet.
