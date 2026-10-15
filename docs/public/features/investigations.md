---
title: Investigations
slug: features/investigations
description: Ask a question about your code and get the answer on a board tab of its own, with the lines that prove it and a chat to go on, then start work, write a spec or build a prototype from it.
section: How-to
group: Plan on the board
order: 24
updated: 2026-10-15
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
---

An **investigation** is a question an agent answers by reading your
repositories. It changes no code. What it finds is posted on a board tab of
its own, so the team reads the answer on the board and not only in a chat.
The tab has its own chat for follow-up questions, and from the tab you can
start work, write a spec or build a prototype.

## Ask

Use the [work composer](canvas.md#work-composer), on **Home** or with
**Start work** (`⌘J`) on any page, or **New investigation** in the sidebar's
**Investigate** section:

1. Write the question, for example "Why is sign-in slow?".
2. Check the context: the chips (what you added, and on a board what is
   ticked or selected) and "and N pinned". **+** picks blocks from any board;
   **Attach**, then **A repository**, adds a repository.
3. Choose **Investigate** and press **Investigate**.

Yard makes a tab on the board the target button names (the board you are on,
else the first) and opens it. The tab is named after the first line of the
question. You need edit access, and the runner has to be
online.

The repositories the agent reads are put on the tab as repository blocks
from the start. They are the repositories in the context (repository chips
and repository blocks), read-only. With none in
the context, they are the repositories you pinned. The agent reads those
(and a repository the question names); when the answer needs another one, it
asks before reading it, as an open question or a question card. See
[which repositories the agent reads](agents.md#which-repositories-the-agent-reads).
Files you attach go with the question only: they are not put on a board.

A failing check has **Investigate** on the Monitors page. It asks "Why does
the check … fail at step N?" with the check, its steps and its last failing
run as context. See [monitors](monitors.md#view).

## The tab

An investigation's tab is an ordinary tab with three additions:

- A search icon marks it among the board's tabs, on the strip along the
  bottom of the canvas ([board tabs](canvas.md#board-tabs)). In the sidebar it
  is a row in the **Investigate** section, which lists every investigation of
  the workspace, with a dot while the agent works.
- A bar over the canvas says how it stands (below).
- The chat at the right is the investigation's own chat, headed by the
  question and the word **Investigation**. From a window 1150px wide it is a
  fixed column: it cannot be floated or minimised. On a narrower window the
  chat button at the bottom opens it as a sheet.

The agent posts, in this order:

1. the repository it read (already on the tab);
2. a note **Answer**: what is the case, then why;
3. a note **What it found**: the findings as a short list, each with a link
   to its file;
4. the lines that prove each finding, as code excerpts tied to the
   repository block;
5. a note **Open questions**: a checklist of what the code could not settle
   and what a person has to decide.

Then it lays the tab out. The blocks are ordinary blocks: move them, edit the
notes, pin one, or select some and use the work composer as on any tab.

## The bar over the tab

| It reads | When | What it offers |
| --- | --- | --- |
| **Investigating**, with the step the agent is on | A turn is running, or the agent asked you a question in the chat | Nothing: answer in the chat if it asked. |
| **Finished**, "5 blocks posted. Use them for:" | The turn ended and there is something on the tab | **Start work**, **Write spec**, **Build prototype** |
| **Stopped**, with what happened | The turn failed, was stopped, or ended without posting anything | **Ask again** |

**Ask again** sends the question to the same chat once more. While an
investigation runs, Home lists it under **In progress** as "Investigating",
with the board it posts to.

## Go on from it

**Start work**, **Write spec** and **Build prototype** use every block of the
tab as context and the question as the request:

- **Start work** makes a project whose agent starts at once in its own
  branch, and opens it.
- **Write spec** makes a project that begins with a spec to review, and opens
  it. See [projects and specs](projects-and-specs.md#the-spec-page).
- **Build prototype** puts a prototype block on the same tab, joined to the
  blocks by thin lines, and asks for its first round. See
  [prototypes](prototypes.md).

The agent ends its reply with one to three **Suggested next step** cards in
the chat: what to do, one sentence on why, and the same three buttons with
the one it suggests first. A button on a card passes the card's title on as
the request. Viewers see the cards and the bar without buttons.

## Follow-up questions

Write in the tab's chat. The message goes to the same agent conversation,
the bar reads **Investigating** again, and the agent adds to the same tab: it
updates the notes that changed and posts a new note and new excerpts for a
new finding. It does not start another tab.

Deleting the tab closes its chat. The messages are kept, and the tab's files
stay in the workspace's [history](history.md).

## What an investigation may do

- It reads the workspace's copies of the repositories, which are read-only.
  It makes no project, no branch, no worktree and no pull request.
- It writes only to its own tab.
- It runs with your agent account, like any chat. The agent and model are
  the ones chosen with the work composer's model pill, or the workspace's
  defaults.

## Through the API

- `POST /v1/workspaces/{ws}/investigations` asks: `question`, and optionally
  `blocks`, `boardId`, `repos`, `attachments`, `monitorIds`, `excludedPins`
  and the agent. It answers the investigation, whose id is its tab's id.
- `GET /v1/workspaces/{ws}/investigations` lists the investigations on tabs
  you may open, newest first, with their state: `running`, `finished` or
  `failed`.
- `POST /v1/investigations/{id}/continue` goes on from one: `as` is `work`,
  `spec` or `prototype`.
- A follow-up is a message in the investigation's chat
  (`POST /v1/chats/{id}/messages`).

See the [API reference](../api.md).
