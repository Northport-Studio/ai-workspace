---
title: Runs — what agents, tests and the merge queue are doing
slug: features/runs
description: One place for every run of a project or the whole org: agent turns, test runs and merges. The overview, Running, Tests, the merge queue, and a run's own page with its log and artifacts.
section: How-to
group: Run a project
order: 27
updated: 2026-12-30
covers:
  - apps/web/src/routes/(app)/*/*/runs/**
  - apps/web/src/lib/runs/**
  - apps/api/src/v1/runs.ts
---

# Runs

A **run** is one piece of work a machine did: an agent's turn on an item or in a chat, a test run, a merge. **Runs** lists them for a project (`/<org>/AL/runs`) or for every project (`/<org>/all/runs`). Open it from the rail, or press `G R`.

Its tabs:

- **Overview**: what is running now, the recent runs with their project, machine, duration and result, and the figures of the last days. Click a run to open its page.
- **Running**: what runs now and what waits, on which machine.
- **Tests**: the test runs and how each one went.
- **Merge queue**: each project's queue of work to merge. Drag a row to change the order, **Retry** one that failed, **Remove** one, or **Pause** the queue. Work gets here from [Items › Ready to ship](items.md#ready-to-ship).

A run's page (`/<org>/AL/runs/<run>`) has its title, who started it, where it ran, how long it took and how it ended, its log, and the artifacts it kept, to open or download.
