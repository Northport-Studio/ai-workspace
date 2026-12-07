---
title: Charts as context
slug: context/charts
description: What an agent reads when you give it a chart, live or as a dated snapshot, and how stats from your canvases reach a workspace chat.
section: How-to
group: Work together
order: 21
updated: 2026-12-07
covers:
  - packages/shared/src/entity/mod-kinds.ts
  - packages/shared/src/entity/components.ts
  - apps/api/src/lib/entities/store.ts
  - apps/web/src/lib/chat/chat-composer.svelte.ts
  - apps/api/src/lib/monitors/insights.ts
---

You can give an agent a chart the same way as anything else: drag it onto a chat or a project, or add it from ⌘K. See [Drag in context](drag-in.md).

## What the agent reads

The agent does not see the chart as a picture. It gets a short text file about it, made from what Yard has stored for the chart:

- its title, its kind (`chart`) and its id
- the chart type (line, bar, pie, table and so on), what is on the x and y axes, and its title
- its rows, as one line of data, when the chart keeps its rows (at most 5000)
- for a live chart, where its data comes from: the source, the query text and who approved it, and where the chart is used

The file is made again for every message, so the agent reads the chart as it is stored at that moment.

> **Note**
> Yard does not run a chart's query when the agent reads it. If the chart keeps no rows of its own, the agent gets the query but no data.

## Live or snapshot

A chart you drop on a chat comes in live: its chip in the message box says **Live ·**. Choose the chip to make it a snapshot instead. Yard then makes a dated copy, named after the chart and the day, and the chip says **Snapshot ·**. Like every chip, it also says how much of the model's context it takes: see [How big the context is](../features/chat.md#context-size).

A snapshot keeps the chart's rows as they were and leaves out its query. It does not change when the chart does. Switching a snapshot back to live is not available.

In [Everything](../features/everything.md), a chart shows where it is used ("Used in N"), and a snapshot shows its date.

## Personal fields

Some fields of a thing can be personal, such as a person's name in a row. These are left out, and the file says how many were withheld. The chip then says **N personal hidden ·**. Choosing it asks: "Let the AI read this thing's personal fields in this chat? Other chats still won't." See [Chat](../features/chat.md#things-and-personal-data).

## Stats from your canvases

The numbers, graphs and tables on your canvases are stats, a different thing from charts. See [Stats](../features/stats.md). In a workspace chat, the agent can read your approved stats:

- each one's title, how it is shown, its source and question, the approved query, and its last result (at most 40 rows)
- only stats on canvases you may open, at most 30
- values in columns set to "Only people" are left out

After the answer, Yard adds a line saying which stats the agent read, and which it did not because they are set to "Only people".

For everything else that goes into the agent's context, see [What the AI gets](what-the-ai-gets.md).
