---
title: Apps
slug: features/apps
description: Run a project's web front end, API or database on a hoster, read its logs, browse its data and open its URLs.
section: How-to
group: Run a project
order: 16
updated: 2026-10-09
covers:
  - apps/api/src/lib/apps/**
  - apps/api/src/v1/apps.ts
  - apps/api/src/v1/app-config.ts
  - apps/api/src/v1/app-env.ts
  - apps/api/src/v1/app-proposals.ts
  - packages/shared/src/contract/apps.ts
  - docker/box/yard.ts
---

A project's repositories often hold something you can run: a web front end,
an API, a worker, a database. The **Apps** tab of a project runs them on a
**hoster**, from the project's worktree as it is right now (uncommitted
changes included), and gives each one a URL.

A hoster is a machine with a domain of its own, registered on the
organization's **Hosters** page (see the CLI reference, `yard hoster`). Apps
never run on the runner that holds your files: the hoster gets a packed copy
of the worktree, which travels through the organization's storage bucket.

## Running apps

In the Apps tab:

- **Start all** starts every app, the ones others depend on first.
  **Stop all** stops them; their data stays.
- Each app has **Start** or **Stop**, **Restart** (rebuilt only when the
  files changed), **Logs** (build and run, live) and, for a database,
  **Browse data**: its tables, their rows page by page, and a query box.
  Queries are read only: a query that writes is refused.
- **Reset…** removes an app's container, image and logs. Without **Keep
  data**, a database's volume and credentials go too, and it starts empty
  next time.
- Each public port of an app has its own URL:
  `https://<app>-<project>-<repo>.<domain>`, or
  `https://<app>-<port>-<project>-<repo>.<domain>` when an app has several.

An app is **team** by default: opening its URL asks for a Yard sign-in, and
only people who can see the project get in. A port can be made **public**
instead.

Closing a project stops its apps. Deleting a project removes them, with
their data.

## Where app setups live

App setups are stored in Yard, never in the repository, in three layers. A
lower layer replaces an app of a higher one as a whole.

| Layer | Who edits it | What it is for |
| --- | --- | --- |
| Org default | org admins | **Save as org default** in a workspace's settings: every workspace with the repository starts with these apps. |
| Workspace | workspace members | The source of truth: every project of the workspace sees the same apps. |
| Project | project members | Try a new app, or a change to one, on one branch. **Promote to workspace** when it is ready. |

Since every project sees the workspace's apps, an app added in one project
shows up in the others at once. A project whose branch does not have the
app's folder (or its `Dockerfile`) shows it as **Not on this branch**, and it
cannot be started there until that branch has the change. An inherited app
can be hidden in a workspace or a project.

A project with apps of its own says so: its **Apps** tab is marked **Only
here**, and the tab opens with a banner, "N apps only in this project",
and **Promote to workspace**, which moves all of them to the workspace layer
(each app's row keeps its own button too). Once they are promoted, every
project of the workspace sees them and the marker goes away.

An app's kind says how it runs: `service` (setup, build and start commands
in a base image), `static` (build once, then serve a folder), `dockerfile`,
or `database` (Postgres, MySQL or Redis, with a volume of its own).

## Env variables

An app runs with, in this order (the later one wins):

1. what Yard sets itself: `PORT`, `HOST`, `PUBLIC_URL`, the URLs of the
   other apps of the repository, and each database's URL in the variable the
   app names for it;
2. the app's own defaults;
3. the workspace's values (the **Apps** tab of the workspace settings);
4. the project's values (the Env panel of the Apps tab).

There are no personal values: whoever starts an app, a person or the agent,
it gets the same env. A value can be **secret**: it is stored sealed, shown
masked, never sent back by Yard, and kept out of logs. In a value,
`{{secret:NAME}}` is filled in with a secret value called `NAME`, and
`{{app.<name>.url}}` with another app's URL.

## The agent

**Set up apps** asks the agent to propose the apps. Start it from the
workspace settings' **Apps** tab (**Set up with the agent**) or from a
project's empty Apps tab: either way the message goes to your chat in the
**workspace**, not to a project, and no project is created for it. Started
from a project, the message names that project.

The agent reads the repositories, checks what the workspace already has
(`yard app config show`), and proposes each app as a card in the chat: its
name, repository and kind, the setup, build and start commands, the ports and
who may open each URL (**Team** or **Public**), the health check, what it
depends on and which databases it binds. Edit any field on the card, or
**Edit as JSON** for the rest. Nothing is saved until you press **Confirm**,
which saves the card as you edited it to **This project** (offered when the
setup named one) or the **Whole workspace**. **Skip** leaves it out; **Confirm
all** saves every card still open. What was saved or skipped stays on the
cards, for everyone in the chat and after a reload; viewers see the cards
without the buttons.

In a project, the agent can run the project's apps with the `yard` command
in its box: `yard app list`, `start`, `stop`, `restart`, `reset`, `logs`,
`db tables`, `db rows` and `db query`. To set up or change an app it proposes
a card the same way; it saves one directly with
`yard app config set <repo> <file.json>` (project layer only) only when you
ask it to. `yard-shot url <app url>` signs in to a team app by
itself, and `yard app ticket <url>` prints a header for `curl`. The agent
can only reach its own project's apps.
