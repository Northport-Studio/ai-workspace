---
title: Stats and Quick start
slug: features/stats
description: Ask your database a question on a board, approve the query an agent writes for it, and keep the answer as a number, a graph or a table. And the five steps a new workspace opens on.
section: How-to
group: Plan on the board
order: 22
updated: 2026-10-10
covers:
  - apps/web/src/lib/canvas/stat-blocks.svelte.ts
  - apps/web/src/lib/canvas/block-chats.svelte.ts
  - apps/web/src/lib/canvas/StatDialogs.svelte
  - apps/web/src/lib/canvas/blocks/Stat.svelte
  - packages/shared/ui/canvas/StatBlock.svelte
  - packages/shared/ui/canvas/StatForm.svelte
  - packages/shared/ui/app/QuickStartRow.svelte
  - apps/web/src/routes/(app)/*/w/*/start/**
  - apps/web/src/routes/(app)/*/w/*/monitors/insights/**
  - apps/api/src/v1/insights.ts
  - apps/api/src/lib/monitors/insights.ts
  - apps/api/src/lib/chat/block-chats.ts
  - apps/api/src/lib/quick-start.ts
---

A **stat** is a block on a board: one question to a database of yours, shown
as a number, a line or bar graph, or a table. You add one the way you add a
note, and it stays on the board with its last answer.

## Add a stat {#add}

On any board choose **Add**, then **Stat**. The form asks for three things:

- **Database**: a PostgreSQL database connected to the workspace, or
  **Connect a database** to add one. Use a read-only user. The address and
  password are sealed; nobody reads them back, agents included. The
  workspace's databases are listed, renamed and removed on the
  [Monitors](monitors.md#insights) page, under **Databases**.
- **Question**: in plain words, such as "How many teams signed up this week?".
- **Show as**: **Let the result decide**, **Number**, **Graph** or **Table**.

**Ask** puts the block on the tab at once. It says **Working** while an agent
writes the query, with what the agent is doing.

## Approve the query {#approve}

Nothing an agent wrote runs against your data until a person approves it.
When the agent has a query, the block shows it, names the database, and
offers **Approve and run**. **Edit the query** lets you change the SQL first;
saving your version approves it.

Yard accepts one `SELECT` (or `WITH … SELECT`) and nothing else: a `DELETE`
is refused before it reaches the database. The query runs in the workspace's
box on its runner, in a read-only transaction, with a 60-second limit and at
most 10 000 rows.

## Change a stat {#change}

A stat's menu ("…" on the selected block, or a right-click) has:

| Entry | What it does |
| --- | --- |
| Change the question | The new question goes to the stat's agent and comes back as a new query to approve. The answer you have stays on the block until you approve the new one. |
| Edit the query | Change the SQL yourself. Saving it approves it, and it runs. |
| Show as | Number, graph or table. Only the drawing changes; nothing runs. |
| Run again | Runs the approved query now. |
| Refresh | **Only when I run it**, **Every hour** or **Every day**. |
| Open its log | Shows the stat's agent at work, see below. |
| Delete | Removes the block and its query. |

A tab's menu in the bottom bar has **Run all stats again** when the tab holds
stats.

A stat that fails stays on the board and shows the error. **Ask the agent to
fix it** sends the error to the stat's agent, which proposes a corrected
query for you to approve.

## The log of a stat {#log}

Every stat has a chat of its own, apart from the workspace's chats. **Open
its log** shows it in the chat panel, titled with the stat's name: the
agent's messages, the commands it ran, and the query it handed in. The
context line reads "Context: this stat", and what you write there goes to
that stat's agent. Closing the log's tab puts it away; the block keeps it,
and it is there again after a reload.

A stat that is working says so on the canvas and in the tab's list view,
where a query that waits for you reads **Approve**.

## Insight boards from before {#insight-boards}

Insights used to be boards under Monitors. Each of them is now a tab of a
board named **Stats**, with one stat per card, already approved and with its
last result. The old address of an insight board opens its tab.

## Agents and stats {#agents}

Ask the workspace agent in the chat ("add a stat for failed payments per
week") and it adds the stat with `yard insight add`; the query still waits
for your approval. Projects do not make stats.

## Quick start {#quick-start}

A new workspace opens on **Quick start**: five things that show what a
workspace does. Each row has one button that opens the real place for it.

1. Put a repository on a board.
2. Pin what every project should know.
3. Write a spec and make a project from it.
4. Draft monitors from your repositories.
5. Ask your database a question.

A row is marked done when the workspace holds what it describes, however
that came about: a repository block on any board, a pinned block, a project
made from a spec, a monitor that is running, an approved stat. Pressing a
button never marks anything.

The sidebar shows "Quick start, 2 of 5" until every row is done or you
choose **Hide this guide**. **Show the quick start** in the workspace menu of
the top bar brings it back. The guide is a page: it never covers your work.

The chat on that page knows the five steps. Ask it what is left, or to do
one ("draft the monitors for me").
