---
title: Runs — what agents, tests and the merge queue are doing
slug: features/runs
description: One place for every run of a project or the whole org: agent turns, test runs and merges. The overview, Running, Tests, the merge queue, and a run's own page with its log and artifacts.
section: How-to
group: Run a project
order: 27
updated: 2027-01-02
covers:
  - apps/web/src/routes/(app)/*/*/runs/**
  - apps/web/src/lib/runs/**
  - apps/web/src/lib/library/insert-into-doc.svelte.ts
  - apps/api/src/v1/runs.ts
  - apps/api/src/v1/agent-chats.ts
---

# Runs

A **run** is one piece of work a machine did: an agent's turn on an item or in a chat, a test run, a merge. **Runs** lists them for a project (`/<org>/AL/runs`) or for every project (`/<org>/all/runs`). Open it from the rail, or press `G R`.

Its tabs:

- **Overview**: what is running now, the recent runs with their project, machine, duration and result, and the figures of the last days. Click an agent's run to open its chat, or any other run to open its page. A run's number always opens its page. A chip on the row names the item or doc the run works on, and leads to it. Right-click a run for the same places, **Copy link** and **Ask about this run**.
- **Chats**: every agent chat you can see, the ones at work first with the step they are on, then the recent ones. A chip names the item or automation a chat is attached to. Narrow it to **Working** or **Mine**, or search by title, item or person. A chat that is waiting for you says **Needs you**.
- **Running**: what runs now and what waits, on which machine.
- **Tests**: the test runs and how each one went.
- **Merge queue**: each project's queue of work to merge. Drag a row to change the order, **Retry** one that failed, **Remove** one, or **Pause** the queue. Work gets here from [Items › Ready to ship](items.md#ready-to-ship).

A run's page (`/<org>/AL/runs/<run>`) has its title, who started it, where it ran, how long it took and how it ended, its log, and the artifacts it kept, to open or download.

## Put a run in a doc {#insert-into-doc}

**Insert into a doc** on a run's page puts the run as a card at the end of one of its project's docs. It goes into the doc you opened last in that project. If you have not opened one, you pick the doc from a list. A doc that already has the run is left as it is. The toast's **Open** takes you to the doc. A run that is not in a project has no button.
