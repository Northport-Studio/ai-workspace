---
title: Calendar
slug: features/calendar
description: Keep your own entries, share some with the project, and see cycle key dates, your items' due dates and the days docs and messages mention.
section: How-to
group: Plan in docs
order: 16
updated: 2026-12-30
covers:
  - mods/calendar/**
  - apps/web/src/lib/calendar/**
  - apps/api/src/lib/calendar.ts
---

# Calendar

**Calendar** is a [mod by Yard](../mods/by-yard.md) of its own. It was part
of Plan, and stayed a mod when Plan folded into [Items](items.md). Open it
from **Calendar** in the sidebar, in a project. It shows a week or a month.
On it you find:

- **Your entries.** Add one with **Entry**, or by clicking a day. An entry is
  private: only you see it, in the calendar, in search and in links. Tick
  **Share with workspace** and everyone in the project sees it, though only
  you can change it.
- **Key dates** of the project's cycles and events, such as COB, Onward,
  Code freeze and End. Cycles are in [Items](items.md).
- **Due dates** of the items assigned to you.
- **Days that are mentioned.** Type `@` and a day in a doc (`@tomorrow`,
  `@2026-12-16`) to mention it. The day then lists that doc, and so does a
  message that mentions it. A running work log is just a doc whose headings
  mention days.

The last three are not stored as entries. Change the cycle, the item or the
doc and the calendar follows.

**Previous**, **Today** and **Next** move through the weeks or months.
**View** switches between **Week** and **Month**. **Show** filters what you
see: **All**, **Mine** (your entries and due dates) or **Workspace** (shared
entries and key dates).

## Mentions link both ways

An entry's **Notes** can mention a doc, an item or a project with `[[…]]`.
The mentioned thing then lists the entry among its links. That link only
shows to people who may see the entry, so a private entry stays private.

## On a phone

The week becomes a list of days. The month is a grid with a dot for each
day that has something, and tapping a day opens its week.

Google Calendar sync is not available yet.

## Turning it off

Calendar is on by default. Turn it off on the [Mods page](../mods/mods.md)
and it leaves the sidebar; its address then says the mod is off and links
to it.
