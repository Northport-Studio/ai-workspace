---
title: What Yard is
slug: what-is-yard
description: Yard keeps a team's items, docs, chat, files, prototypes and runs in one place, with coding agents that work on your own machines and leave pull requests to review.
section: Start
order: 0
updated: 2027-01-02
covers:
  - apps/web/src/lib/marketing/content.ts
  - apps/web/src/lib/shell/places.ts
  - apps/web/src/lib/shell/phone/PhoneTabBar.svelte
  - docs/architecture.md
---

Yard is one place for everyone working on a product. Items, docs, chat,
files, prototypes and runs live together in **projects** and link to each
other. When a piece of work is ready, you hand it to a coding agent: it plans
it for you to approve, works in its own container on a machine of yours, and
ends with pull requests for someone to review, or with files.

## The parts

- **Organizations** hold people, settings, machines and storage. You belong
  to one or more and switch between them from the menu at the top of the
  sidebar.
- **Projects** live inside an organization. Each has a key (`AL`) and its own
  items, docs, files, prototypes, canvases, automations, apps, repositories
  and members. **All projects** shows every project's work at once. See [the
  project home](projects/project-home.md).
- **Machines** are the computers that do the work: your laptop through Yard
  Desktop, a server or a cloud VM you connect, or one Yard provides. Files,
  containers, terminals and agents live on the machine; the website and the
  API never run your code. See [Machines](computers/machines.md).
- **Agents** are Claude Code, Codex and Cursor, with Grok as Experimental.
  Each person signs in with their own account, and agents only ever run
  inside containers. An agent can call another agent, also on another
  machine, and its work streams into the same chat ([Agents calling
  agents](projects/agents-calling-agents.md)).
- **Mods** are add-ons: integrations such as Jira, and custom additions
  anyone can make. Turn one on, add one from GitHub, have an agent make one,
  or keep one in a project's `.yard/mods` folder. See [What a mod
  is](mods/mods.md).

## The apps

Each app is on the rail, for one project or for all of them:

- **Items**: every piece of work, with a key (`AL-12`), as a list, a board,
  cycles and a backlog. An agent plans an item, you approve, it builds. See
  [Items](features/items.md).
- **Inbox**: what needs you, from mentions to review requests and failed
  tests. See [Inbox](features/inbox.md).
- **Chat**: channels, direct messages and chats with agents. See
  [chat](features/chat.md).
- **Runs**: what agents, tests and the merge queue are doing. See
  [Runs](features/runs.md).
- **Docs**: pages the team writes together, live. See [Docs](features/docs.md).
- **Files**: every file of a project, with history and trash. See
  [files](features/files.md).
- **Code**: the project's repositories, with an editor, git and terminals.
  See [Code](features/code.md).
- **Prototypes**: clickable screens an agent builds, to present and review.
  See [prototypes](features/prototypes.md).
- **Automations**: schedules, triggers and checks that run agents or scripts.
  See [Automations](features/automations.md).
- **Apps**: what a project hosts, with its deploys and logs. See
  [apps](features/apps.md).

**People** and **Agents** list who works in the organization.
**Insights** and **Feedback** are apps too, and with **Preview** and
**Research** they can be turned off in Settings › Features. **Photos**, for
pictures and videos, is off until you turn it on there. See [Features you
can turn off](features/features.md).

At the top of the window is one tab, in slanted text, that follows where you
go. Double-click it, drag it or choose its pin to keep it open: the next page
then gets a tab of its own. A page opened in a new tab is kept too. Any tab
can be closed, and the pin lets a kept one go again.

On a phone, Home, Inbox, Items and Chat are tabs at the bottom and the rest
are under **More**. See [Yard on your phone](install/phone.md).

## What makes it different

- **Everything is files with history.** Docs, items and uploads are
  files on the machine. You can see who changed what and revert anything.
- **Your machines, your storage.** Connect your own machines and keep files
  in your own Cloudflare R2, Amazon S3 or Google Cloud Storage bucket.
- **Agents never push.** You push branches and open, review and merge pull
  requests from Yard, and they are made as you.
- **Agents ask when they are missing context.** Questions show up in the
  item's conversation, and the person who started the work is told.

## Where to go next

- **Start:** [getting started](getting-started.md) sets up an organization
  and your first project.
- **Install:** [the `yard` CLI](install/cli.md), [connecting a
  computer](install/runner.md) and [Yard on your phone](install/phone.md).
- **Mods:** [what a mod is](mods/mods.md), [mods by Yard](mods/by-yard.md),
  [make one with AI](mods/make-with-ai.md) and the [mod
  reference](mods/reference.md).
- **Tutorials:** [your first
  item](tutorials/first-project.md) and [pointing an agent at
  things](tutorials/pointing-agents.md).
- **Reference:** the [API](api.md), the [CLI](reference/cli.md) and the
  [hotkeys](reference/hotkeys.md).
- **Examples and tips:** [example uses and prompts](examples.md) and
  [tips](tips.md).
