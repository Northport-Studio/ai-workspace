---
title: Pointing an agent at blocks
slug: tutorials/pointing-agents
description: Give an agent exactly the context it needs: selected blocks as chips, your account setting, frames, the design system, a repository or one file.
section: Tutorials
order: 3
updated: 2026-11-01
covers:
  - packages/shared/ui/resource/ResourceChip.svelte
  - apps/web/src/lib/chat/**
  - apps/web/src/lib/docs/demos/context-chips.svelte.ts
  - packages/shared/ui/app/composer/ComposerChips.svelte
  - packages/shared/ui/app/composer/ComposerAttachMenu.svelte
---

An agent works from what you give it. In Yard that is your docs and
canvases: what you select goes with your message, and with nothing
selected nothing else goes (unless your account is set to read the whole
workspace).

## Chips are the selection

Open the chat over a canvas and select blocks: each one shows as a chip
above the message box. Remove a chip with its ×, or select something else.
Try it here, on sample data:

```demo context-chips
```

Starting work works the same way: the [work
composer](../features/canvas.md#work-composer) shows its context as chips,
and **+** opens the context picker to add more. Drag a row from the
sidebar, a block from the canvas, a row of the Files panel or a chat tab
onto it ("Drop to add as context") to add that too. The chat's message box
takes the same drops: they become chips for the next message.

## Keep what always matters at hand

Some blocks belong in most conversations: the product brief, the design
system, the coding conventions. Nothing goes along by itself, so put them
where you reach them fast: select one and choose **Pin to the sidebar**
under **More**, or drag it onto **Pinned** in the sidebar. The work composer
offers your sidebar pins as one **Pinned** chip; open it to leave one out
of a message. Your pins are yours alone. If you would rather the agent always
see everything, choose **The whole workspace** under **Account settings**,
**Agent context** ([account
preferences](../features/account-preferences.md#default-context)).

## Point at the design system

Keep the design system on a canvas as a frame: the component list, a
screenshot of the tokens, a link to the live catalogue. Select the frame
when you ask for UI work, and say so in the message:

```text
Build the bulk-select bar with the components in the design system frame.
No new colours: use the tokens.
```

## Point at a repository or a file

- Select a **repository** block to give the agent the whole repository.
- Pin lines in the repository explorer as **highlights** with a note: the
  agent gets the lines and your note.
- Extract a file onto a canvas as a block and select just that file when
  the question is about it.
- In a project's spec, type `@` to mention a block, a file or a repository
  by name.
- In a project's chat, **Attach** then **Blocks** or **A repository**
  links a block or a repository to the project; the next message tells the
  agent it was newly added.

## Frame what belongs together

A frame is one piece of context. Gather the note, the mockups and the
research for one feature into a frame, and selecting the frame selects all
of it. See [frames and contexts](../features/groups-and-contexts.md).

## Next

- [Tips](../tips.md) for getting good results.
- [Chat](../features/chat.md) in full.
