---
title: Plan — cycles, goals and tasks
slug: features/plan
description: Set how often cycles start and they make themselves. Give a cycle your own phases and dates, set goals per area, and move tasks between cycles, the board and the Backlog. Unfinished tasks roll over. Start a project from a task.
section: How-to
group: Plan in docs
order: 15
updated: 2026-12-06
covers:
  - apps/web/src/routes/(app)/[[]org]/w/[[]workspace]/plan/**
  - apps/web/src/lib/plan/**
  - apps/api/src/v1/cycles.ts
  - apps/api/src/v1/tasks.ts
  - apps/api/src/lib/plan.ts
  - apps/api/src/lib/plan-schedule.ts
  - packages/shared/src/plan/**
---

**Plan** in the sidebar opens the current cycle: the one running today, else the next one, else the latest. The arrows beside its name step to the cycle before or after.

## A schedule, not hand-made cycles

The first time, Plan asks **How often does your team plan?** and offers these choices:

- **Weekly**, starting on a weekday you pick;
- **Every 2 weeks**, starting on a weekday;
- **Monthly, on a date**, such as the 1st;
- **Monthly, on a weekday**, such as the first Thursday;
- **Custom**: every N weeks or months.

The next cycles are listed under the choices as you pick. **Start cycles** saves the schedule. From then on, the next cycle is made before the current one ends.

**Cycle settings** (the gear in the cycle's head) changes:

- **Schedule**: a change applies from the next cycle on. The running cycle keeps its dates. Cycles that have not started are re-dated, and their tasks stay in them.
- **Names**: *Cycle 14*, or the dates (*Dec 8 – Dec 21*). Any cycle can be renamed.
- **Unfinished tasks**: when a cycle ends, they **roll over** to the next one (the default), **move to the backlog**, or **stay** in the ended cycle.
- **Phases for new cycles**: a template, by day of the cycle, copied into each new cycle.

**New event** (in the cycle's **…** menu) makes a cycle by hand, for a launch or an offsite (`kind = event`). An event shows its tasks on the board. **Import a sheet** makes a cycle from a sprint sheet pasted as CSV or TSV. The first row names the columns: *Area* (or Team), *Goal*, *Driver*, *Contributors*, *Informed*, *Effort* and *Impact*. Any other column whose cells are dates becomes a date in the cycle. **Archive** hides a finished cycle; **Restore** brings it back.

## Phases and dates

No phase is built in. **Phases** on the cycle's bar opens the cycle's own list, which has two parts:

- **Phases** are date ranges, such as *Build* or *Polish*.
- **Dates** are single moments, with or without a time, such as *Code freeze 17:00* or *Demo*.

You can add, rename or remove them, or drag the grip to reorder them (Alt+↑/↓ works too). **Use these for every new cycle** saves them as the schedule's template, by day of the cycle. The bar shows the phases, the dates and today, along with how many tasks are done. The [calendar](/docs/features/calendar) shows the dates too.

## Goals

Each goal belongs to an area (Frontend, Backend, Design…) and has a driver, contributors, effort and impact (1–5). Clicking a goal's card shows only its tasks. **+ Goal** adds one.

## Tasks

Every task has a short number in the workspace, such as **T-42**, which search finds.

- **Cycles** shows the cycles side by side:
  - **the last one, folded**: what was done and what rolled over;
  - **this one**;
  - **the next two**.

  Drag a task to another cycle to move it. A rolled-over task says where it came from (*from Cycle 13*). The next cycle's head offers **Undo** for the rollover.
- **Board** groups the cycle's tasks by status: To do, Doing, In review and Done. Drag a task between columns to change its status.
- **Backlog** opens a rail of tasks without a cycle. Drag a task from it into a cycle, or back.
- **Mine**, a goal, an assignee and **Find a task** filter both views.

Click a task to open it in a side panel. There you can change its title, notes, status, assignee, goal, cycle (or **Move to** the next cycle) and due date. Only people in the workspace can be assigned. The panel also shows what is linked to the task.

## Start a project from a task

**Start a project** makes a project whose agent starts with the task as context, and links the two (`started_from`). The task then shows the project's state and its pull requests: open, merged or closed.

## Data

```schema
## plan_schedule | How a workspace's cycles repeat; one row per workspace
workspace_id | text | primary key | The workspace
cadence | text | not null | weekly, monthly_date or monthly_weekday
every | smallint | not null, default 1 | Every N weeks or months
weekday | smallint | | 1–7, Monday is 1
month_day | smallint | | For monthly_date
nth | smallint | | 1–4, or -1 for the last; for monthly_weekday
anchor_on | date | not null | The first cycle's start
name_style | text | not null, default number | number or dates
next_number | integer | not null, default 1 | The next cycle's number
unfinished | text | not null, default roll | roll, backlog or keep
phase_template | jsonb | not null, default [] | Phases by day of the cycle
updated_by | text | not null | Who set it last; the maker of the cycles it makes
```

```schema
## cycle | New columns
number | integer | | Its number, for a scheduled cycle
scheduled | boolean | not null, default false | Made by the schedule
phases | jsonb | not null, default [] | Its phases and dates
rolled_over_at | timestamptz | | When its unfinished tasks moved on
```

```schema
## task | New columns
rolled_from_cycle_id | text | references cycle | The cycle it last rolled over from
rolled_count | smallint | not null, default 0 | How many times it rolled over
```

## API

- Cycles:
  - `GET /v1/workspaces/{ws}/cycles` (it also makes any scheduled cycle that is due);
  - `POST /v1/workspaces/{ws}/cycles`;
  - `POST /v1/workspaces/{ws}/cycles/import`;
  - `GET/PATCH /v1/cycles/{id}` (`phases`, `saveAsTemplate`, `archived`);
  - `POST /v1/cycles/{id}/rollover/undo`.
- Schedule:
  - `GET/PUT /v1/workspaces/{ws}/plan-schedule`;
  - `POST /v1/workspaces/{ws}/plan-schedule/preview`.
- Goals:
  - `POST /v1/cycles/{id}/goals`;
  - `POST /v1/cycles/{id}/goals/order`;
  - `PATCH/DELETE /v1/cycle-goals/{id}`.
- Tasks:
  - `GET/POST /v1/workspaces/{ws}/tasks`;
  - `GET /v1/workspaces/{ws}/tasks/{number}`;
  - `GET/PATCH/DELETE /v1/tasks/{id}`.

Changes are announced as `plan.changed` on the workspace channel. An hourly job also makes the cycles that are due.
