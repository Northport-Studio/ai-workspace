---
title: Projects and specs
slug: features/projects-and-specs
description: What a project is, where your projects are, and how its work is written down as items with a spec and done criteria.
section: How-to
group: Run a project
order: 6
updated: 2026-12-30
covers:
  - apps/web/src/lib/org-home/**
  - apps/api/src/lib/project-templates.ts
  - apps/api/src/lib/items/sync.ts
  - apps/web/src/lib/items/MoreTab.svelte
  - apps/web/src/lib/items/CriteriaTiles.svelte
  - apps/web/src/lib/items/PlanTab.svelte
  - packages/shared/src/criteria.ts
---

A **project** holds one piece of your organization's work: a game, a client's
website, an app. It has a name and a key of 2 to 6 capital letters or digits,
such as `AL`, and it lives on one machine, its home machine. Everything in it
carries its key: its items are `AL-1`, `AL-2` and so on, and its pages are at
`/<org>/AL/…`.

A project has parts. You choose them when you make it, and each is an app in
the project:

- **Items**: the work, each piece handed to a person or an agent. See
  [Items](items.md).
- **Docs**, **Files** and **Prototypes**: what the project knows and makes.
- **Channel**: its chat.
- **Automations**: what runs on a schedule or on an event.
- **App**: what it hosts.
- **Photos**: the project's pictures and video. See [Photos](photos.md).

## Your projects {#the-projects-page}

The org home, at `/<org>/all`, shows a card for each project you can open.
Drag a card to change the order. **Archive** in a card's menu moves it to
**Archived projects**, where **Recover** brings it back. Guests see only the
projects they were given.

Pick **All projects** instead of one project to see every project's items,
docs and runs together.

## Make a project

Choose **New project** on the org home, or open the **New** menu. You give it a
name, a key, its parts, its repos and what it may use. See
[New project and templates](../projects/templates.md).

What a project may use of the organization (machines, agent accounts,
secrets) is in [Access to org resources](../projects/grants.md).

## A project's home

Open a project to see its home: what is running, what waits on you, its
worktrees and its repos, and a way to run it. See
[A project's home](../projects/project-home.md).

## Specs and done criteria

Each item is planned before it is built. An agent writes the plan and its done
criteria, and the item waits on you on its **Plan** tab: **Approve plan and
run** lets the agent build it, **Request changes** sends it back. See
[Plan it](items.md#plan-it).

The done criteria are a task list under `## Acceptance criteria` in the
item's spec. The agent ticks each one as the work meets it.

### Areas, priorities and tags {#criteria-marks}

Criteria can say what they are about and how much they matter, in the spec
itself:

```markdown
## Acceptance criteria

### Behaviour
- [x] Shift-click selects a range of tiles (must) #keyboard
- [ ] Delete offers undo for 10 s (should)
- [ ] Tiles fade in (nice) #polish
```

- A `###` heading under `## Acceptance criteria` is an area.
- `(must)`, `(should)` and `(nice)` (or `(nice to have)`) set how much a
  criterion matters.
- `#tags` at the end of a line group criteria across areas. A `#` inside a
  sentence is just text.

The **Plan** tab shows the criteria as **Must**, **Should** and **Nice to
have** tiles, each with how many are met. A spec with no marks shows one
**Done criteria** tile.

## The project's context {#the-project-s-context}

What an item's agent is given shows under the item's **More**, **Context**:
each doc, file and item it got, with what each brought along. With nothing
given, it says "No context given". **More**, **Files** lists the files attached
to the item, which are copied into its box for the agent.

To see the same from inside the work, run `yard context` in the item's
terminal. See [What the AI gets](../context/what-the-ai-gets.md).

## Sub-items {#sub-projects}

An item can have sub-items: follow-up work that belongs to it. They show
under the item's **More**, **Children**, each with its key and status. Each is
an item of its own, with its own plan and work.

## What opens in place {#opens-in-place}

Clicking an item in the list opens it beside the list, so the list stays as it
was. **Open full page** opens the item's own page. See
[Items](items.md#the-list-and-the-board).

## More

- [Runs](runs.md): every agent turn, test run and merge of a project.
- [Code](code.md): a project's worktrees in an editor.
- [Work on another computer](../projects/another-computer.md): run commands on
  another machine.
