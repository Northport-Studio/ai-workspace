---
title: Pointing an agent at things
slug: tutorials/pointing-agents
description: Give an agent exactly the context it needs: what the page shows, attachments and links in the composer, pins, your Agent context setting, the design system, a repository or one file.
section: Tutorials
order: 3
updated: 2026-12-30
covers:
  - apps/web/src/lib/shell/panel/Ask.svelte
  - apps/web/src/lib/ask/ask-context.svelte.ts
  - apps/web/src/lib/composer/Composer.svelte
  - apps/web/src/lib/composer/triggers.ts
  - apps/web/src/lib/shell/Pinned.svelte
  - apps/web/src/lib/files/FilesList.svelte
  - apps/web/src/lib/canvas/repo-block-menu.ts
  - apps/web/src/lib/code/RepoExplorer.svelte
  - apps/web/src/lib/settings/sections/agent-context/**
  - apps/web/src/lib/format/default-context.ts
  - apps/web/src/lib/docs/demos/context-chips.svelte.ts
---

An agent works from what you give it. In Yard that is what you are looking
at, what you attach or link in the message, and nothing else unless your
account is set to read more.

## What you are looking at goes along

Open **Ask** in the right panel (`⌘J`). Above its message box, **Looking
at** shows chips for what the page shows: the item, file, run or Inbox
thread you have open, and what you selected in it. Each chip goes with
your next question; remove one with its × to leave it out of that
question. Try the idea here, on sample data:

```demo context-chips
```

On a canvas, choose **Ask the agent** in a block's menu to start a
question about that block. **Open in Chat** moves an Ask conversation into
[Chat](../features/chat.md) when it grows into more than a question.

## Attach and link in the message

Every message box in Yard is the same composer:

- **Attach** offers **Upload** (or drop or paste files), **From Files**
  for a file the project already has, and **Link object** for an item, a
  doc or anything else in Yard.
- Type `#` to link an object by name, and `@` to mention a person or an
  agent.
- Type `/` for commands.

In an item, add what the agent needs in the item's conversation: the
composer there takes uploads, files and links. See [Your first
item](first-project.md).

## Keep what always matters at hand

Some things belong in most conversations: the product brief, the design
system, the coding conventions. Nothing goes along by itself, so put them
where you reach them fast: choose **Pin** in a file's menu in Files, or in
a block's menu on a canvas. Your pins show under **Pinned** in the sidebar,
and **All pinned** opens the Pinned page. A pin is a bookmark, not
context: link it with `#` or **Link object** when a message needs it. Your
pins are yours alone.

If you would rather the agent always see more, open **Settings**, **Agent
context** and choose **The whole workspace** or **The whole project**
([account preferences](../features/account-preferences.md#default-context)).

## Point at the design system

Keep the design system in a doc: the component list, a screenshot of the
tokens, a link to the live catalogue. Link the doc when you ask for UI
work, and say so in the message:

```text
Build the bulk-select bar with the components in the design system doc.
No new colours: use the tokens.
```

## Point at a repository or a file

- Open the repository in [Code](../features/code.md) to read it, or link
  it to the item so the agent works in it.
- On a canvas, **Explore files** on a **repository** block opens its
  explorer: pin lines there as **highlights** with a note, and the agent
  gets the lines and your note.
- Link one file with **From Files** or `#` when the question is about it.

## Gather what belongs together

A doc is one piece of context. Gather the note, the mockups and the research
for one feature in a doc, and linking the doc brings all of it, each thing
once.

## Next

- [Tips](../tips.md) for getting good results.
- [Chat](../features/chat.md) in full.
