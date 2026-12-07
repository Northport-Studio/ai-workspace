---
title: Drag in context
slug: context/drag-in
description: Give a chat or a project what it should know by dragging docs, files, repositories, charts, issues and projects onto it, from ⌘K, or with yard context in a terminal.
section: How-to
group: Work together
order: 20
updated: 2026-12-07
covers:
  - apps/web/src/lib/workspace/drag.svelte.ts
  - apps/web/src/lib/workspace/nav-items.svelte.ts
  - apps/web/src/lib/chat/context-size.svelte.ts
  - packages/shared/ui/dnd/item.ts
  - apps/web/src/lib/palette/palette.svelte.ts
  - docker/box/yard.ts
---

Context is what you give an agent to read along with your message. You give it by dragging things onto a chat or a project. For what the agent then gets, see [What the AI gets](what-the-ai-gets.md).

## What you can drag

Rows from the sidebar (Recents, Projects, Messages), from [Everything](../features/everything.md), and the tabs above your work: docs, prototypes, sheets and canvases, projects, research, repositories, files and pictures, monitors, chats, charts, and issues from a task tool such as Jira. You can also drag selected words and links.

Some things are only linked, not held: chats, monitors, stats, goals and uploads. Dropped on a project, they are not kept as its context: its chat names them with a link instead.

## Where to drop it

While you drag, each place says what a drop will do:

| Drop on | What happens |
| --- | --- |
| A chat's message box | "Drop to attach to this chat". Words: "Drop to quote in this chat". |
| A project, doc or prototype in the sidebar or its tab | "Drop to attach to …" that one. A project row is [below](#project-row). |
| The context box in the sidebar | "Drop to add to your context". It gathers things to start a project with later. |
| A doc | "Drop to reference in this doc". A file is added to the doc. |
| A **Linked** panel | "Drop to attach here". |
| A canvas | "Drop to place on this sheet". |

Dragging a tab out of its row adds it as context; the tab stays where it is.

Some drops are refused, and the place says why:

- A file from your computer goes on a chat, your context or a doc only. To keep one in the workspace, use **Upload** in Everything.
- Nothing moves between workspaces.
- A chat that is not taking anything right now, or a doc you cannot edit, takes nothing.

## On a project row {#project-row}

A project's row in the sidebar, under **Projects** or **Recents**, takes anything that may be context: a doc, a file, a repository, a task, a chart, a thing a mod adds (a Jira issue). A project does not take another project. The thing is added to the project's context with everything it depends on, the same as at the project's start, and it shows as a new chip on the project's **Context**.

A note says "… added to the context of …" with **Undo**. Undo takes out exactly what that drop added: the things it linked, and the files Yard wrote for them. A file that was copied into the project stays, because the agent may have changed it.

## How much it takes {#size}

In a chat's message box each chip says about how many tokens it takes ("3.2k"), and a bar under the chips holds the total against the model's context window: amber from 80%, red past it. A chip the agent would get nothing of says **0**. Yard works these numbers out from the same files the message would give, before you send. See [Context size](../features/chat.md#context-size).

## Without dragging

- In ⌘K, pick a row and press **⇥** to add it to the chat. The palette stays open, so you can add more. **⌥↵** shows more: open it, add it to the chat, start a project with it, add it to the tray, copy its link.
- On a focused row, **⌥A** opens a menu with **Your context** and your open projects.
- A sidebar row's menu has **Attach to…**.
- In Everything, select rows and use **Add to chat**, **Add to a project** or **Keep in tray**.
- In a doc, selected text offers **Attach** and **Start a project from this**.

The [context box](../getting-started.md#finding-your-way) and [projects' context](../features/projects-and-specs.md#the-project-s-context) have more on what each keeps. [Chat](../features/chat.md#context) has the chips you see in the message box.

## From a terminal

In a project's terminal, `yard context` lists what the project was given, each thing with its files and what brought it in.

`yard context add <path>…` adds a file of the workspace to the project, with what it depends on:

```sh
yard context add docs/checkout.md
yard context add canvas/launch.md uploads/brief.pdf
```

Paths are under the workspace: `docs/…`, `canvas/…`, `prototypes/…` or `uploads/…`. Other paths are refused. You need edit access to the project. Something already there is not added twice.

## Charts and personal fields

A chart comes in live, and you can make it a dated snapshot. See [Charts as context](charts.md).

Things from a task tool can carry personal fields, such as who an issue is assigned to. These are hidden from the AI until you allow them for that chat. See [Chat](../features/chat.md#things-and-personal-data).
