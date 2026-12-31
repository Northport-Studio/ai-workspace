---
title: Plan is part of Items now
slug: features/plan
description: Plan is part of Items now. Cycles, the Backlog and the sheet import are views of Items; the calendar is its own app.
section: How-to
group: Plan in docs
order: 15
updated: 2026-12-31
covers:
  - packages/shared/src/mod/fold.ts
  - apps/web/src/lib/items/cross/**
---

Plan had its own page for cycles, goals and tasks. It is part of **Items**
now: its tasks are [items](items.md), and the old page opens Items.

## Where things went

- **Cycles**: open **Items** in a project and pick **Cycles** in the
  sidebar or in the switch above the list (`?view=cycles`).
- **Backlog**: the **Backlog** view of Items (`?view=backlog`) holds what
  is not in a cycle yet.
- **Import a sheet**: **Import CSV or TSV** in the Cycles view opens
  **Import items**. Paste the sheet, and tick **Put them in a new cycle**
  to give the rows a cycle with a start and an end.
- **Calendar**: an app of its own on the rail. See [Calendar](calendar.md).

## Old addresses

Old Plan links open **Items**, and old task numbers such as `T-42` open the
item they became. Plan is part of Yard: it is not on the [Mods
page](../mods/mods.md) and can't be turned off.
