---
title: Calendar
slug: features/calendar
description: Keep your own entries, share some with the workspace, and see the dates of cycles, your tasks' due dates and the days docs and messages mention.
section: How-to
group: Plan in docs
order: 16
updated: 2026-12-06
covers:
  - apps/web/src/routes/(app)/[[]org]/w/[[]workspace]/calendar/**
  - apps/web/src/lib/calendar/**
  - apps/api/src/v1/calendar.ts
  - apps/api/src/lib/calendar.ts
---

# Calendar

**Calendar** in the sidebar shows a week or a month. On it you find:

- **Your entries.** Add one with **Entry**, or by clicking a day. An entry is **private**: only you see it, in the calendar, in search and in links. Turn on **Share with workspace** and everyone in the workspace sees it, though only you can change it.
- **Dates of cycles and events** from [Plan](/docs/features/plan): the dates each team gives its cycles (a *Code freeze 17:00*, a *Demo*) and the start of each phase. None are built in.
- **Due dates of your tasks**: tasks assigned to you that have a due date.
- **Days that are mentioned.** Type `@` and a day in a doc (`@tomorrow`, `@2026-12-16`) to mention it. The day then lists that doc, and so does a message that mentions it. A running work log is just a doc whose headings mention days.

None of the last three are stored as entries. Change the cycle, the task or the doc and the calendar follows.

**Show** filters what you see. **Mine** shows your entries and due dates. **Workspace** shows shared entries and plan dates.

## Mentions link both ways

An entry's notes can mention a doc, a task or a project, for example `[[task:…]](T-42)`. The mentioned thing then lists the entry in its **Linked** panel. That backlink only shows to people who may see the entry, so a private entry stays private.

## On a phone

The week becomes a list of days. The month is a grid with a dot for each item, and tapping a day opens its week.

Google Calendar sync is not available yet.
