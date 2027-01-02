---
title: Plan is part of Items now
slug: features/plan
description: Plan is part of Items now. Cycles and the sheet import are views of Items.
section: How-to
group: Plan in docs
order: 15
updated: 2027-01-02
covers:
  - packages/shared/src/mod/fold.ts
  - apps/web/src/lib/items/cross/**
---

Plan had its own page for cycles, goals and tasks. It is part of **Items**
now: its tasks are [items](items.md), and the old page opens Items.

## Where things went

- **Cycles**: open **Items** in a project and pick **Cycles** in the
  sidebar (`?view=cycles`). What is open and in no cycle is listed at its
  end, under **Not in a cycle**.
- **Backlog**: items nobody has started on are the **Planned** view
  (`?view=planned`); links to the old Backlog open it.
- **Import a sheet**: **Import CSV or TSV** in the Cycles view opens
  **Import items**. Paste the sheet, and tick **Put them in a new cycle**
  to give the rows a cycle with a start and an end.

## Old addresses

Old Plan links open **Items**, and old task numbers such as `T-42` open the
item they became. Plan is part of Yard: it is not on the [Mods
page](../mods/mods.md) and can't be turned off.
