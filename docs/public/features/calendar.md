---
title: Calendar
slug: features/calendar
description: Keep your own entries, share some with the workspace, and see cycle key dates, your tasks' due dates and the days docs and messages mention.
section: How-to
group: Plan in docs
order: 16
updated: 2026-12-10
covers:
  - mods/calendar/pages/calendar.svelte
  - mods/calendar/lib/calendar.svelte.ts
  - apps/web/src/lib/calendar/**
  - mods/calendar/api/calendar.ts
  - apps/api/src/lib/calendar.ts
---

# Calendar

**Calendar**, under **More in workspace** at the foot of the sidebar, shows a week or a month (the row says how many items are on today). On it you find:

- **Your entries.** Add one with **Entry**, or by clicking a day. An entry is **private**: only you see it, in the calendar, in search and in links. Turn on **Share with workspace** and everyone in the workspace sees it, though only you can change it.
- **Key dates** of cycles and events from [Plan](/docs/features/plan): COB, Onward, Code freeze, End, and any others.
- **Due dates of your tasks**: tasks assigned to you that have a due date.
- **Days that are mentioned.** Type `@` and a day in a doc (`@tomorrow`, `@2026-12-16`) to mention it. The day then lists that doc, and so does a message that mentions it. A running work log is just a doc whose headings mention days.

None of the last three are stored as entries. Change the cycle, the task or the doc and the calendar follows.

**Show** filters what you see. **Mine** shows your entries and due dates. **Workspace** shows shared entries and plan dates.

## Mentions link both ways

An entry's notes can mention a doc, a task or a project, for example `[[task:…]](T-42)`. The mentioned thing then lists the entry in its **Linked** panel. That backlink only shows to people who may see the entry, so a private entry stays private.

## On a phone

The week becomes a list of days. The month is a grid with a dot for each item, and tapping a day opens its week.

Google Calendar sync is not available yet.

Calendar belongs to the **Plan** [mod by Yard](../mods/by-yard.md). With Plan turned off, the Calendar page says so and its API answers `404`.
