---
title: Investigations
slug: features/investigations
description: A question an agent answers by reading your repositories, with the answer in a doc of its own and the lines that prove it.
section: How-to
group: Plan in docs
order: 24
updated: 2026-12-30
covers:
  - packages/shared/src/contract/investigation.ts
  - apps/api/src/v1/investigations.ts
  - apps/api/src/lib/chat/investigations.ts
  - apps/api/src/lib/chat/prompt.ts
  - apps/api/src/lib/chat/investigation-doc.ts
  - apps/web/src/lib/workspace/investigations.ts
  - apps/web/src/lib/files/files-list.svelte.ts
  - apps/web/src/lib/shell/panel/Ask.svelte
---

An **investigation** (a research project) is a question an agent answers by
reading your repositories. It changes no code. The answer is a **doc** of its
own, named "Investigate: " and the question, so the team reads it like any
other doc and not only in a chat.

For a quick question, use **Ask** in the right panel instead: it answers in
the panel and makes no doc.

## Find and start one

Investigations are listed in [Files](files.md) under the **Research** kind,
with who started them. Open one to read its doc.

The web app has no button to start a new investigation yet. An agent
or a script starts one through the API (below): Yard makes the
investigation with a doc for the answer. The doc is named "Investigate: "
and the first line of the question ("Investigate: Why is sign-in slow?").
You need edit access, and the computer has to be online.

The repositories the agent reads are the repositories in the context
(repository chips and repository blocks), read-only. With none in the
context, it reads none, except a repository the question names; when the answer needs another one, it asks
before reading it, as an open question or a question card. See
[which repositories the agent reads](agents.md#which-repositories-the-agent-reads).
Files you attach go with the question only: they are not put in a doc or on a canvas.

## The doc

The doc starts with the question as a quote and three sections, which the
agent fills:

1. **Answer**: what is the case, then why.
2. **What it found**: the findings as a short list, each naming the lines
   that prove it as a reference to the repository file.
3. **Open questions**: a checklist of what the code could not settle and
   what a person has to decide.

When the evidence is spatial (many excerpts side by side, a flow, groups of
files), the agent also makes a [canvas](canvas.md#canvas-page) for it
and embeds it in the doc, under What it found. Most investigations have no
canvas.

The doc is an ordinary doc: edit it, comment on it, reference it from
another doc, or use it as context for work. From the doc's **Start work**
menu you can turn it into a plan and items, or make a prototype from it (see
[docs](docs.md)).

## Follow-up questions

A follow-up goes to the same agent conversation, and the agent works in the
same doc: it changes the sections when the answer changes and adds findings
and open questions. It does not start another doc.

## What research may do

- An investigation reads the project's copies of the repositories, which are read-only.
  It makes no item, no branch, no worktree and no pull request.
- It writes only to its own doc, and to a canvas it makes for that doc.
- It runs with your agent account, like any chat. The agent and model are
  the ones the request names, or the project's defaults.

## Through the API

- `POST /v1/workspaces/{ws}/investigations` asks: `question`, and optionally
  `blocks`, `context`, `contextPaths`, `repos`, `attachments`, `monitorIds`
  and the agent. It answers the investigation: its id, its `docId` and its
  state.
- `GET /v1/workspaces/{ws}/investigations` lists the investigations you may
  open, newest first, with their state (`running`, `finished` or `failed`)
  and `answer`, the first lines of the Answer section.
- `POST /v1/investigations/{id}/continue` goes on from one: `as` is `work`,
  `spec` or `prototype`, with the doc as context.
- A follow-up is a message in the investigation's chat
  (`POST /v1/chats/{id}/messages`).

See the [API reference](../api.md).
