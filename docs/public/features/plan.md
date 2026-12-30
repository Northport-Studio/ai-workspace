---
title: Plan is part of Items now
slug: features/plan
description: The Plan mod folded into Items. Cycles, the Backlog and the sheet import are views of Items; the calendar is its own mod.
section: How-to
group: Plan in docs
order: 15
updated: 2026-12-30
covers:
  - mods/plan/mod.json
  - packages/shared/src/mod/fold.ts
  - apps/web/src/lib/items/cross/**
  - mods/calendar/mod.json
---

Plan used to be a mod with its own page for cycles, goals and tasks. It is
part of Yard now: its tasks are [items](items.md), and its page opens
**Items**.

## Where things went

- **Cycles**: open **Items** in a project and pick **Cycles** in the
  sidebar or in the switch above the list (`?view=cycles`).
- **Backlog**: the **Backlog** view of Items (`?view=backlog`) holds what
  is not in a cycle yet.
- **Import a sheet**: **Import CSV or TSV** in the Cycles view opens
  **Import items**. Paste the sheet, and tick **Put them in a new cycle**
  to give the rows a cycle with a start and an end.
- **Calendar**: a mod of its own now. See [Calendar](calendar.md).

## On the Mods page

Plan is listed under **Part of Yard now** on the [Mods page](../mods/mods.md).
It can't be turned on or off, and what it held is in Items.
