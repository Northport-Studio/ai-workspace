---
title: A project's home
slug: projects/project-home
description: The page a project opens on, with its prototypes, items, docs, repos and worktrees, apps, automations and activity, and how to run the project from it.
section: How-to
group: Run a project
order: 4
updated: 2026-12-30
covers:
  - apps/web/src/lib/project-home/**
  - apps/api/src/v1/project-home.ts
  - "apps/web/src/routes/(app)/[org]/[scope]/+page.svelte"
  - apps/web/src/lib/projects/DuplicateProjectDialog.svelte
  - apps/web/src/lib/projects/duplicate.svelte.ts
---

A project opens on its home, at `/<org>/<KEY>` (for example `/acme/GULL`). The home shows the project on one
page: what is in it, what is going on, and where it runs. Open it by picking the project in the scope picker or
the sidebar.

Only people who can open the project see its home. Anyone else gets the same "not found" page as for a project
that does not exist.

## The head

The head shows the project's name and key, and the people in it. Its buttons:

- **Playtest** opens a sheet with a link for testers. When the project's app is not running, the sheet says
  where to start it. **Build for playtest** deploys the app and gives it a link.
- **Ask** (`⌘J`) opens Ask in the right panel, with the project as what it is looking at. When the project has a
  default agent, the button says **Ask** and the agent's name.
- **Run locally** runs the project's app. Its menu has more choices; see [Run the project](#run).
- **⋯** has **Duplicate project…**, for people who can edit the project. See [Duplicate a project](#duplicate).

## Where it is stored

The **Where … is stored** strip names the project's two folders:

- The project folder holds plain files: anything you or an agent saves. **Open in Files** opens it in
  [Files](../features/files.md).
- The `.yard/` folder inside it holds Yard's own objects: the project's docs, prototypes and apps, each with its
  own page. Files hides this folder; `⇧⌘.` shows it.

## The cards

Each card shows the newest few entries and links to the full app. An empty card says what would go in it.

| Card | What it shows |
| --- | --- |
| **Prototypes** | How many there are, and the newest. **Build prototype** opens Prototypes. |
| **Items** | How many are open, and the current cycle's progress ("5 of 8 done") with its end date. Then the newest open items, each with who works on it. **New item** opens [Items](../features/items.md) with a new row. |
| **Docs** | How many there are, and the newest. **All docs** opens [Docs](../features/docs.md). |
| **Repos** | The project's repositories and their worktrees. Each worktree shows its branch, how many commits it is ahead, how many files changed, and its pull request. |
| **Apps** | The project's hosted apps and their state: **Live**, **Starting**, **Waiting**, **Crashing** or **Stopped**. **Deploy** opens Apps to deploy one. |
| **Automations** | The project's automations, with the next time each runs, or **Paused** or **On a trigger**. Automations of the whole organization are marked **from org**. One that fails shows **Failing**. **All** opens Automations. |
| **Activity** | Recent changes to items, docs, prototypes and apps. |

### A worktree's menu {#worktrees}

Each worktree in **Repos** has a menu:

- **Open in editor** opens it in [Code](../features/code.md).
- **Open pull request** opens the branch's pull request on GitHub, when it has one.
- **Rename branch**, **Hand to an agent** and **Remove worktree** open the page of the item the worktree belongs
  to, where you do them.

**Worktree** above the list offers "From `<default branch>` in `<repo>`" for each of the project's repositories.
Only people who can edit the project can change worktrees.

## Run the project {#run}

What runs is the project's hosted app. The project needs one first: deploy a demo from **Apps** (see
[Apps](../features/apps.md)). The run button's menu has:

- **Run locally** (`⌘R`) runs the app on your own computer: the one you connected with
  [Yard for desktop](../install/desktop.md).
- **Run on** a box (`⌥⌘R`) runs it on the organization's box that hosts apps.
- **Build for playtest** gives the app a link for testers.
- **Deploy demo…** opens Apps.

A choice that cannot run now is greyed out, and its tooltip says why. For example, the computer is offline, or
hosting is off for it. While the app runs on your computer, the button changes to **Stop**. Only people who can
edit the project can run it.

When the machine the project lives on is offline, the home shows **Machine offline**: agents and runs in the
project wait for it. **Run on** a box starts the app on the box instead. See [Machines](../computers/machines.md).

## Duplicate a project {#duplicate}

**Duplicate project…** in the head's **⋯** menu makes a copy of the project. Give it a name, and a key if you like.
Leave the key empty and Yard makes one from the name. The copy takes over:

- the project's settings and parts;
- its saved views;
- its repositories, cloned again;
- its machines, agent accounts and secrets (see [Access](grants.md));
- its members.

Turn on **Copy open items** to copy the open items too. They are copied as planned, with new numbers.

## From the API

`GET /v1/projects/{project}/home` returns everything on the home in one call. See the [API reference](../api.md).
