---
title: Calendar
slug: features/calendar
description: Keep your own entries, share some with the workspace, and see cycle key dates, your tasks' due dates and the days docs and messages mention.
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

**Calendar** in the sidebar shows a day, a week or a month. Switch with **Day**, **Week** and **Month** (or the keys D, W and M); **Today** and the arrows (or ← and →) move through time. The calendar remembers the view you left it in.

Day and week show the hours. Entries sit at their time, side by side when they overlap, and a line marks the time now. Key dates, due dates, mentioned days and all-day entries sit in the **All day** row at the top.

On it you find:

- **Your entries.** Add one with **Entry** (or N), by clicking an empty hour in a day or week, or by clicking a day in the month. An entry is **private**: only you see it, in the calendar, in search and in links. Turn on **Share with workspace** and everyone in the workspace sees it, though only you can change it. Your entries have an olive edge, other people's a grey one, and a lock marks a private entry.
- **Key dates** of cycles and events from [Plan](/docs/features/plan): COB, Onward, Code freeze, End, and any others.
- **Due dates of your tasks**: tasks assigned to you that have a due date.
- **Days that are mentioned.** Type `@` and a day in a doc (`@tomorrow`, `@2026-12-16`) to mention it. The day then lists that doc, and so does a message that mentions it. A running work log is just a doc whose headings mention days.

None of the last three are stored as entries. Change the cycle, the task or the doc and the calendar follows.

**Show** filters what you see. **Mine** shows your entries and due dates. **Workspace** shows shared entries and plan dates.

## Mentions link both ways

An entry's notes can mention a doc, a task or a project, for example `[[task:…]](T-42)`. The mentioned thing then lists the entry in its **Linked** panel. That backlink only shows to people who may see the entry, so a private entry stays private.

## On a phone

The week becomes a list of days, with the time of each entry beside it. The month is a grid with a dot for each item, and tapping a day opens that day.

Google Calendar sync is not available yet.
