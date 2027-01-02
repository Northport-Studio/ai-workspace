---
title: Drag in context
slug: context/drag-in
description: Give an agent what it should know by attaching files and things to a message, linking things to an item, or with yard context in a terminal.
section: How-to
group: Work together
order: 20
updated: 2027-01-02
covers:
  - apps/web/src/lib/composer/Composer.svelte
  - apps/web/src/lib/links/drag-link.svelte.ts
  - apps/web/src/lib/links/drag-link-app.svelte.ts
  - apps/web/src/lib/shell/DragLayer.svelte
  - apps/web/src/lib/commands/defaults.ts
  - packages/shared/ui/dnd/item.ts
  - apps/runner/src/cli/context.ts
  - docker/box/yard.ts
---

Context is what you give an agent to read along with your message. You give it in the message box, or by linking things to the item the agent works on. For what the agent then gets, see [What the AI gets](what-the-ai-gets.md).

## In the message box

The message box of an item's conversation, of Chat and of **Ask** in the right panel takes attachments:

- Drop files from your computer on it: it says **Drop to attach**. Pasted pictures and links are attached too.
- The paperclip's **Attach** menu has **Upload**, **From Files** (a file of the project) and **Link object** (an item, doc, prototype and so on).
- Type `#` to link a thing, and `@` to name a person or an agent.

Each attachment shows as a tile or a chip above the text. Remove it with its **×** before you send.

## Link things to an item

Drag a thing onto the head of an item's page: while you drag, it says "Link to …" with the item's name. Drop it and the two are linked. The note that follows has **Undo**, which takes the link away again.

Some drops are refused, and the hint says why: "A thing cannot be linked to itself", or "Only things of the workspace can be linked" for something that is not a thing of the project, such as a file from your computer.

Without dragging, press **Mod+L** (**Link to…**) on an item's page and pick what to link.

What an item is linked to is context for its agent. See [the item's context](../features/projects-and-specs.md#the-project-s-context).

## From a terminal

In an item's terminal, `yard context` lists what the item was given, each thing with its files and what brought it in.

`yard context add <path>…` adds a file of the project to the item, with what it depends on:

```sh
yard context add docs/checkout.md
yard context add canvas/launch.md uploads/brief.pdf
```

Paths are under the project: a doc's file (`.yard/docs/<name>.ydoc/index.md`, or `docs/…` in an older project; `.yard/docs.json` lists them), `canvas/…`, `prototypes/…` or `uploads/…`. Other paths are refused. You need edit access to the item. Something already there is not added twice.

## Charts and personal fields

A chart comes in live, and you can make it a dated snapshot. See [Charts as context](charts.md).

Things from a task tool can carry personal fields, such as who an issue is assigned to. These are hidden from the AI until you allow them for that chat. See [Chat](../mods/personal-data.md#personal-fields-stay-hidden).
