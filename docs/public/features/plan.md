---
title: Plan — cycles, goals and tasks
slug: features/plan
description: Plan a cycle of weeks or an event with its key dates and goals per area, place tasks in weeks or on a board, keep the rest in the Backlog, and start a project from a task.
section: How-to
group: Plan in docs
order: 15
updated: 2026-12-07
covers:
  - apps/web/src/routes/(app)/[[]org]/w/[[]workspace]/plan/**
  - apps/web/src/lib/plan/**
  - apps/api/src/v1/cycles.ts
  - apps/api/src/v1/tasks.ts
  - apps/api/src/lib/plan.ts
---

**Plan**, under **More in workspace** at the foot of the sidebar (with the current cycle's name beside it), opens the current cycle: the one running today, else the next one, else the latest. The picker in the header opens any other cycle, archived ones included, so a team can look back at any week.

## Cycles and events

- **Cycle** makes a cycle with a name, a start and an end. Its key dates start as *COB*, *Onward*, *Code freeze* and *End*, spread over the cycle; the pencil beside **Key dates** changes, adds or removes them.
- **Event** is the same with `kind = event`, for a launch or an offsite. An event shorter than a week shows its tasks as one list instead of weeks.
- **Import sheet** makes a cycle from a sprint sheet pasted as CSV or TSV. The first row names the columns: *Area* (or Team), *Goal*, *Driver*, *Contributors*, *Informed*, *Effort*, *Impact*. Any other column whose cells are dates becomes a key date. An empty area cell takes the area of the row above. People are matched to the organisation's members by name or email, and anyone not found is left out.
- **Archive** hides a finished cycle from the list; it stays readable from the picker.

## Goals

Each goal belongs to an area (Frontend, Backend, Design…) and has a driver, contributors, informed people, effort and impact (1–5). The arrows reorder goals. Progress counts the goal's tasks: done out of all of them, not counting dropped ones.

## Tasks

Every task has a short number in the workspace, such as **T-42**, which search finds.

- **Weeks** shows one column per week from the cycle's start date. The current week is outlined, and each week lists the key dates that fall in it. Tasks sit in the week of their planned date. Past weeks list what was done and the pull requests that merged. Tasks with no week wait in **Not in a week**.
- **Board** groups the cycle's tasks by status: To do, Doing, In review, Done.
- **Backlog** lists tasks without a cycle. Moving a task to a cycle (the *Cycle* field) takes it out of the Backlog.

Click a task to change its title, notes, status, assignee, week, goal, cycle or due date. Only people in the workspace can be assigned.

## Start a project from a task

**Start a project** makes a project whose agent starts with the task as context, and links the two (`started_from`). The task then shows the project's state and its pull requests: open, merged or closed.

## API

`GET/POST /v1/workspaces/{ws}/cycles`, `POST /v1/workspaces/{ws}/cycles/import`, `GET/PATCH /v1/cycles/{id}`, `POST /v1/cycles/{id}/goals`, `POST /v1/cycles/{id}/goals/order`, `PATCH/DELETE /v1/cycle-goals/{id}`, `GET/POST /v1/workspaces/{ws}/tasks`, `GET /v1/workspaces/{ws}/tasks/{number}`, `GET/PATCH/DELETE /v1/tasks/{id}`. Changes are announced as `plan.changed` on the workspace channel.

Plan is a [mod by Yard](../mods/by-yard.md). With it turned off, the Plan and Calendar pages say so, `yard task` stops, and these routes answer `404` with the code `feature_off`.
