---
title: What the AI gets
slug: context/what-the-ai-gets
description: What goes into an agent's context when you send a message in Yard, and what is never given to it.
section: How-to
group: Work together
order: 22
updated: 2026-12-07
covers:
  - apps/api/src/lib/chat/prompt.ts
  - apps/api/src/lib/chat/engine.ts
  - apps/api/src/lib/chat/context.ts
  - packages/shared/src/entity/mod-kinds.ts
  - apps/web/src/lib/format/default-context.ts
  - apps/api/src/lib/context-preview.ts
  - packages/shared/src/entity/budget.ts
---

When you send a message, Yard gives the agent a set of instructions and files. This page lists what is in it. Nothing else is given: the agent has no memory of other chats unless you give one as context, and it sees only what is listed here or what it opens itself in its workspace or project.

## What goes in

1. **Where it works.** Whether this is a workspace chat or a project, and how the folders are laid out: in a workspace, `canvas/`, `uploads/`, `sheets/` and `repos/`; in a project, `spec.md`, the project's context and its worktrees.
2. **Repositories.** The workspace's repositories that are ready, or the project's worktrees and the repositories it may only read.
3. **Where you are.** The page or canvas you sent the message from. Project chats and a block's own chat do not get this.
4. **How to work.** Fixed instructions about Yard's tools and the computer the agent runs on. In a workspace chat this includes how to draw a view in a reply (see [Views in a chat](../mods/views.md#chat)).
5. **Its role.** In a workspace with agents set up: the agent's name, its instructions and spec, the rule it works for, and the other agents. An agent's **Notes** are for people and are never sent. See [Agents](../features/agents.md#crew).
6. **Ask before.** In a project, the list of things the agent must ask about first, and the actions and mods it may use.
7. **The spec.** It is written into the message only while the agent writes or carries out the spec. Otherwise the agent reads `spec.md` itself.
8. **Context.** A list of the files you gave it: what you selected or dragged in, attachments, things linked from elsewhere, and in a project what was added since the last message. The list names the files; the agent opens the ones it needs. See [Drag in context](drag-in.md).
9. **The chat so far.** The last 12 messages, each cut after 1500 characters. When the agent runs in a live terminal session that already has them, they are left out.
10. **Your message**, headed with your name: "Dana says: …".

The rules agents follow are in [What an agent is told](../features/agents.md#what-an-agent-is-told).

## How much it is, before you send {#size}

The message box shows how big the context is before you send it. Each chip says about how many tokens it takes, and a bar under the chips holds the total against the context window of the model you picked: amber from 80%, red past it. A chip the agent would get nothing of (no access, gone, or not context) says **0**, and personal fields left out do not count. The numbers come from the same files the message would give, at about four characters a token; the API answers them at `POST /v1/workspaces/{ws}/context/preview` (see the [API reference](../api.md)). See [Context size](../features/chat.md#context-size).

## When nothing is selected

If you send a message without selecting anything:

- On a canvas, no block is given. The agent is told to open `canvas/` if your message is about something on it.
- In a project, your account setting decides. **The whole project** lists everything linked to the project. **Only the spec and what I select** gives only the spec. See [Account preferences](../features/account-preferences.md#default-context).

> **Note**
> The workspace choices, **The whole workspace** and **Only what I select**, do not change a workspace chat yet. A workspace chat gets what is selected, as with **Only what I select**.

## What is never given

- Chats and conversations you are not in.
- Sheets you may not open. They are listed as having no access.
- Personal fields of a thing, such as who an issue is assigned to, until someone allows them for the chat. See [Chat](../features/chat.md#things-and-personal-data).
- Values in stat columns set to "Only people". See [Charts as context](charts.md).
- The values of environment variables and secrets. The agent sees their names.
- The connection details of a stat's database.

To see what a project was given, run `yard context` in its terminal, or open its **Context** tab. See [the project's context](../features/projects-and-specs.md#the-project-s-context).
