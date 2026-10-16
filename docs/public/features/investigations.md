---
title: Investigations
slug: features/investigations
description: Ask a question about your code and get the answer in a doc of its own, with the lines that prove it and a chat to go on, then start work, write a spec or build a prototype from it.
section: How-to
group: Plan on the board
order: 24
updated: 2026-10-16
covers:
  - packages/shared/src/contract/investigation.ts
  - apps/api/src/v1/investigations.ts
  - apps/api/src/lib/chat/investigations.ts
  - apps/api/src/lib/chat/prompt.ts
  - packages/shared/ui/app/InvestigationBar.svelte
  - packages/shared/ui/app/composer/**
  - apps/web/src/lib/workspace/investigation.svelte.ts
  - apps/web/src/lib/workspace/investigations.ts
  - apps/web/src/lib/workspace/work-draft.svelte.ts
  - apps/web/src/lib/workspace/PageWithChat.svelte
  - apps/web/src/lib/workspace/chat-pin.ts
  - apps/web/src/routes/(app)/*/w/*/+page.svelte
  - apps/api/src/lib/chat/investigation-doc.ts
  - apps/web/src/lib/board/BoardShell.svelte
  - apps/web/src/lib/chat/NextStepCards.svelte
---

An **investigation** is a question an agent answers by reading your
repositories. It changes no code. The answer is a **doc** of its own on the
board, so the team reads it like any other doc and not only in a chat. The
doc's chat is the investigation's, for follow-up questions, and from the doc
you can start work, write a spec or build a prototype.

## Ask

Use the [work composer](canvas.md#work-composer), on **Home** or with
**Start work** (`⌘J`) on any page, or **New investigation** in the sidebar's
**Investigate** section:

1. Write the question, for example "Why is sign-in slow?".
2. Check the context: the chips (what you added, and on a board what is
   ticked or selected) and "and N pinned". **+** picks blocks from any board;
   **Attach**, then **A repository**, adds a repository.
3. Choose **Investigate** and press **Investigate**.

Yard adds a doc to the board the target button names (the board you are on,
else the first) and opens it. The doc is named after the first line of the
question. You need edit access, and the runner has to be online.

The repositories the agent reads are the repositories in the context
(repository chips and repository blocks), read-only. With none in the
context, they are the repositories you pinned. The agent reads those (and a
repository the question names); when the answer needs another one, it asks
before reading it, as an open question or a question card. See
[which repositories the agent reads](agents.md#which-repositories-the-agent-reads).
Files you attach go with the question only: they are not put on a board.

A failing check has **Investigate** on the Monitors page. It asks "Why does
the check … fail at step N?" with the check, its steps and its last failing
run as context. See [monitors](monitors.md#view).

## The doc

The doc starts with the question as a quote and three sections, which the
agent fills:

1. **Answer**: what is the case, then why.
2. **What it found**: the findings as a short list, each naming the lines
   that prove it as a reference to the repository file.
3. **Open questions**: a checklist of what the code could not settle and
   what a person has to decide.

When the evidence is spatial (many excerpts side by side, a flow, groups of
files), the agent also makes a [canvas](canvas.md#a-canvas-in-a-doc) for it
and embeds it in the doc, under What it found. Most investigations have no
canvas.

The doc is an ordinary doc: edit it, reference it from another doc, or tick
it as context for work. In the sidebar the investigation is a row in the
**Investigate** section, with a dot while the agent works, and its doc is
listed with the board's docs. It makes no tab.

## The bar under the doc's header

| It reads | When | What it offers |
| --- | --- | --- |
| **Investigating**, with the step the agent is on | A turn is running, or the agent asked you a question in the chat | Nothing: answer in the chat if it asked. |
| **Finished**, "Answered in this doc. Use it for:" | The turn ended and the Answer section has text | **Start work**, **Write spec**, **Build prototype** |
| **Stopped**, with what happened | The turn failed, was stopped, or ended with the Answer section empty | **Ask again** |

**Ask again** sends the question to the same chat once more. While an
investigation runs, Home lists it under **In progress** as "Investigating",
with the board it answers on. The **Investigate** page lists every
investigation with the first lines of its answer, and opens its doc.

## Go on from it

**Start work**, **Write spec** and **Build prototype** use the doc as context
(and the blocks of a canvas embedded in it) and the question as the request:

- **Start work** makes a project whose agent starts at once in its own
  branch, and opens it.
- **Write spec** makes a project that begins with a spec to review, and opens
  it. See [projects and specs](projects-and-specs.md#the-spec-page).
- **Build prototype** puts a prototype at the end of the doc and asks for its
  first round. See [prototypes](prototypes.md).

The agent ends its reply with one to three **Suggested next step** cards in
the doc's chat: what to do, one sentence on why, and the same three buttons
with the one it suggests first. A button on a card passes the card's title on
as the request. Viewers see the cards and the bar without buttons.

## Follow-up questions

Write in the doc's chat. The message goes to the same agent conversation,
the bar reads **Investigating** again, and the agent works in the same doc: it
changes the sections when the answer changes and adds findings and open
questions. It does not start another doc.

## Investigations from before

An investigation made before investigations answered in docs keeps its tab:
its blocks and notes stay there, its sidebar row opens the tab, and the bar
over the tab counts the blocks it posted. Dropping one on a doc embeds its tab
as `[[research:<id>]]`; dropping a newer one references its doc.

## What an investigation may do

- It reads the workspace's copies of the repositories, which are read-only.
  It makes no project, no branch, no worktree and no pull request.
- It writes only to its own doc, and to a canvas it makes for that doc.
- It runs with your agent account, like any chat. The agent and model are
  the ones chosen with the work composer's model pill, or the workspace's
  defaults.

## Through the API

- `POST /v1/workspaces/{ws}/investigations` asks: `question`, and optionally
  `blocks`, `boardId`, `repos`, `attachments`, `monitorIds`, `excludedPins`
  and the agent. It answers the investigation: its id, its `docId` and its
  state.
- `GET /v1/workspaces/{ws}/investigations` lists the investigations you may
  open, newest first, with their state (`running`, `finished` or `failed`)
  and `answer`, the first lines of the Answer section.
- `POST /v1/investigations/{id}/continue` goes on from one: `as` is `work`,
  `spec` or `prototype`.
- A follow-up is a message in the investigation's chat
  (`POST /v1/chats/{id}/messages`).

See the [API reference](../api.md).
