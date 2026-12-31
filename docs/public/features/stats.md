---
title: Stats
slug: features/stats
description: Ask your database a question on a canvas, approve the query an agent writes for it, and keep the answer as a number, a graph or a table.
section: How-to
group: Plan in docs
order: 22
updated: 2026-12-31
covers:
  - apps/web/src/lib/canvas/stat-blocks.svelte.ts
  - apps/web/src/lib/canvas/block-chats.svelte.ts
  - apps/web/src/lib/canvas/StatFormHost.svelte
  - apps/web/src/lib/canvas/StatDialogs.svelte
  - apps/web/src/lib/canvas/blocks/Stat.svelte
  - packages/shared/ui/canvas/StatBlock.svelte
  - packages/shared/ui/canvas/StatForm.svelte
  - apps/web/src/routes/(app)/[[]org]/[[]scope]/insights/**
  - apps/api/src/v1/insights.ts
  - apps/api/src/lib/monitors/insights.ts
  - apps/web/src/lib/insights/**
  - apps/web/src/lib/settings/FieldAccessTab.svelte
  - packages/monitors/src/personal.ts
  - packages/monitors/src/sql-columns.ts
  - apps/api/src/lib/chat/block-chats.ts
  - apps/web/src/lib/canvas/CanvasApp.svelte
---

A **stat** is a block on a canvas: one question to a database of yours, shown
as a number, a line or bar graph, or a table. You add one the way you add a
note, and it stays on the canvas with its last answer.

## Add a stat {#add}

On any canvas choose **Add**, then **Stat**. The form asks for three things:

- **Database**: a PostgreSQL database connected to the project, or
  **Connect a database** to add one. Use a read-only user. The address and
  password are sealed in your browser to your organization's vault: only its computers can open it, Yard's servers cannot; the computer opens them for each query, and nobody reads
  them back, agents included. The
  project's databases are listed, renamed and removed on the
  [Insights](#insights) page, under **Sources**.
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
is refused before it reaches the database. The query runs in the project's
box on its computer, in a read-only transaction, with a 60-second limit and at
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


A stat that fails stays on the canvas and shows the error. **Ask the agent to
fix it** sends the error to the stat's agent, which proposes a corrected
query for you to approve.

## The log of a stat {#log}

Every stat has a chat of its own, apart from the project's chats. **Open
its log** shows it in the chat panel, titled with the stat's name: the
agent's messages, the commands it ran, and the query it handed in. The
line under the composer reads "Reads this stat", and what you write there goes to
that stat's agent. Closing the log puts it away; the block keeps it,
and it is there again after a reload.

A stat that is working says so on the canvas, and a query that waits for you
reads **Approve**.

## Insight boards from before {#insight-boards}

Insights used to be insight boards under Monitors. Each of them is now a
canvas of the project with the board's name, listed under **Canvases**, with
one stat per card, already approved and with its last result. The old address
of an insight board opens its canvas.

## The Insights page {#insights}

**Insights** shows the project's stats as cards, at `/<org>/<KEY>/insights`, each with
the tables its query reads and when it last ran. The cards are every stat of
the project on a canvas you can open. **Add source** connects a PostgreSQL database
(its address is sealed), and the sources are listed under the cards with
**Rename**, **Read tables again** and **Remove**. With a source and no stat
yet, **Add a stat** asks the first question; the query waits on its card until
you approve it. A bar graph whose bars are steps one after another is drawn
with the bars on their side.

A card's **…** menu on this page has **Edit the query**, **What the AI may
read** (below) and **All tables in Settings**. The rest of a stat's menu
(Change the question, Show as, Run again, Refresh, Delete) is on its block
on the canvas.

Insights is part of Yard, and can be turned off for the organization or for
one project in **Settings › Features** (see [Features you can turn
off](features.md)). Off, the page leaves the rail, `yard insight` and the
agent's insight tools stop, and its routes answer `404`. Sources, boards and
stats are kept until it is on again.

The chat is part of the page. From a window 1150px wide it is a fixed column
at the right, headed **Ask about Insights**: it cannot be floated or
minimised. On a narrower window the chat button opens it as a sheet. Its
first context chip is **Stats: Every canvas**, so a
question is asked about the stats on the page; **Edit context** adds a
repository or blocks from any canvas, to ask about the numbers together with
the code. The button reads **Ask**. Asking for a new stat there makes one
the usual way, with a query for you to approve. See
[chat](chat.md#pages-with-their-own-chat).

## What the AI may read {#field-access}

Every column is either **AI can read** or **Only people**. The values of an
"Only people" column are shown to people in the app and are never sent to a
model: an agent is told the column's name and type and nothing else. In a
table such a column carries a lock.

- When a source's tables are read, columns whose name or type looks personal
  (a name, an email address, a phone number, an address, a date of birth, an
  IP address, a token, a password and the like) are **detected** and start as
  "Only people". Everything else starts as "AI can read". A choice you made is
  kept when the tables are read again.
- **Field access** on the Insights page opens the setting (the project's
  **Settings**, **Field access**): every source with its tables and columns. A table has a
  switch of its own: turned off, the AI is not told the table exists, and a
  stat that reads from it sends none of its columns.
- A stat's **…** menu has **What the AI may read** with one row per column of
  its result. A choice there applies to that stat at once and wins over the
  table's.
- A result column takes the choice of the source column with the same name.
  A column the query makes from an "Only people" column under another name
  (`email AS contact`, `lower(email)`) is held back as well, until you open it
  in the stat's menu.

This is enforced by Yard's API, not by the model: the stat's own chat, a chat
message that brings stats as context, and `yard insight list` in a box all get
the result with those values left out. An answer that was given stats ends
with a line the API writes: "Read: Newest customers. Not read: name and email,
which are set to "Only people"."

A stat's last error is told to its agent so it can fix the query. PostgreSQL
can quote the value a query failed on in that error; Yard takes quoted values
out of it before an agent reads it and keeps the names of tables and columns.

## Agents and stats {#agents}

Ask the project's agent in the chat ("add a stat for failed payments per
week") and it adds the stat with `yard insight add`; the query still waits
for your approval. Agents working on items do not make stats. The agent can see a
database's tables and columns with `yard insight tables` (never their
values) to plan several stats at once, and a database whose tables were
never read is read when the agent first needs them.


