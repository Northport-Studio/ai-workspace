---
title: Getting started
slug: getting-started
description: Sign up, set up an organization, connect a machine, invite your team and open your first project in Yard.
section: Start
order: 1
updated: 2026-12-30
covers:
  - apps/web/src/routes/(auth)/**
  - apps/web/src/routes/(app)/onboarding/**
  - apps/web/src/routes/(app)/setup/**
  - apps/web/src/lib/state/setup.svelte.ts
  - apps/web/src/lib/onboarding/**
  - apps/web/src/lib/shell/places.ts
  - apps/web/src/lib/shell/Rail.svelte
  - apps/web/src/lib/shell/Sidebar.svelte
  - apps/web/src/lib/shell/OrgHead.svelte
  - apps/web/src/lib/shell/ScopePicker.svelte
  - apps/web/src/lib/shell/Pinned.svelte
  - apps/web/src/lib/shell/panel/RightPanel.svelte
  - apps/web/src/lib/shell/phone/PhoneTabBar.svelte
  - apps/web/src/lib/org-home/**
  - apps/web/src/lib/project-home/ProjectHome.svelte
  - apps/web/src/lib/project-new/NewProjectDialog.svelte
  - apps/web/src/lib/settings/registry.ts
---

## Create an account

Go to **Create an account** and enter your name, email address and a
password (at least 10 characters), or use **Continue with GitHub** on the
sign-in page. Confirm the address with the code Yard emails you. If someone
invited you, open the link in their invitation instead: after you confirm
your address you join their organization straight away. When the invitation
was sent to one address, the form fills it in for you.

Yard may be in **early access**: the form then says **Join early access**,
and after you confirm your address you see "You're on the early access list"
until the Yard team lets you in; **Check again** looks whether you are in
yet. You get an email when you are. An invitation skips the wait.

## Set up your account

A new account is shown three steps once:

1. **Choose how Yard looks**: the theme (System, Light or Dark), the text
   size (Compact or Comfortable) and the font (Default, Atkinson Hyperlegible
   or Dyslexia-friendly).
2. **Choose what the agent reads when nothing is selected**, in a project
   and elsewhere.
3. **Your first project**: **Start a new organization**, or **Join where I
   was going** when an invitation brought you (**Look around first**
   otherwise).

**Finish setup** saves your picks; **Skip setup** goes on without them. Both
can be changed later under **Settings**, **Appearance** and **Agent
context**. See [account preferences](features/account-preferences.md).

## Set up your organization

**Start a new organization** opens **Get started**, which walks you from an
empty account to a first piece of work. The list beside the steps shows where
you are; a step you skip stays on it as **To do**, your picks are kept if you
leave and come back, and every step can be changed later in **Settings**.

1. **Workspace**: the organization's name, its address
   (`useyard.app/<your-org>`), the name of its first project (the field says
   **Workspace name**) and who joins: invite by email with a role, or **Copy
   invite link** (the link works for 7 days).
2. **Your tools**: what your team already uses, by group: **Code** (GitHub,
   GitLab or **None**), **Tasks** (Jira, Linear), Chat, Design, Payments,
   Data, Monitoring. Each group has **None** and **+ Other…** for a tool not
   listed. Below them, Yard's own features are listed as on, each with a
   switch.
3. **Computer**: the machine where agents run. Add this computer with
   [Yard Desktop](install/desktop.md) or a server with one command, or go on
   with Yard's cloud computer when it is offered. The step moves on by itself
   as soon as your machine connects, and the project is made on it.
4. **AI**: sign in to Claude, ChatGPT (Codex) or Cursor on that machine.
   Teammates sign in to theirs under **Settings**, **Agent accounts**.
5. **Custom tools** (only when you picked one Yard has no mod for): **Ask an
   agent** has an agent read the tool's API docs and say whether a mod is
   worth building, what it would do and what keys it needs. It writes
   nothing until you answer yes in its chat; then it writes the mod as a
   [draft](mods/drafts.md). See [Make a mod with AI](mods/make-with-ai.md).
   This needs a machine and an AI, so it comes after them.
6. **Set up mods**: installing the Yard GitHub App and picking the
   repositories to connect, then each picked mod's own setup (for Jira, its
   site and key). Each can be skipped and done later from **Mods**.
7. **First project**: start from **A task** of your task tool, **A
   repository**, or **An empty folder**, and say what the agent should make.
   With an empty folder the agent works with no version control; download the
   folder from **Files** when it is done. **Start the project** starts the
   work; **Skip** opens the organization instead.

## Connect a machine {#connect-a-runner}

A project needs a machine: the computer where its files, containers and
agents live. An organization admin adds one under **Settings**, **Machines**
(**Computers** in the organization menu at the top of the sidebar goes
there) with **Add a machine**. Yard shows a one-line command with a token to
run on the machine; once it connects, it shows as online and projects can use
it. See [Machines](computers/machines.md) and [Connect a
computer](install/runner.md).

## Open a project

The organization's home (`/<org>/all`) shows a card per project, what is
shared with you, the org's agents, the next automation runs and its machines.
With nothing yet it says **Create your first project**, with **New project**
and, when there is no machine, **Connect a machine**.

**New project** (`⌘⌥N`) asks for a name and a key (two to six capitals, such
as `AL`; every item of the project is numbered with it, `AL-12`), a template,
the parts it has (Items, Docs, Files, Prototypes, a Chat channel,
Automations, a hosted app, Photos), the repositories to attach and what of the
organization it may use. See [Project templates](projects/templates.md) and
[what a project may use](projects/grants.md).

A project opens on its home (`/<org>/AL`): its prototypes, items with the
current cycle, docs, repositories and worktrees, automations and apps, and
recent activity. See [the project home](projects/project-home.md).

## Finding your way

The frame is the same everywhere:

- The **rail** at the far left has Home and the apps, in this order: Inbox,
  Items, Chat, Docs, Files, Runs, Automations, Apps, Code, Photos, Prototypes,
  Canvas, People and Agents. A mod can add an app of its own. Right-click an
  app to hide it from the rail; the same menu brings hidden ones back.
  **Settings** and your **Account** are at its foot.
- The **sidebar** starts with the organization's menu (**Settings**,
  **People**, **Computers**, **Switch organization**) and the **scope**: one
  project, or **All projects** to see every project's items, runs or files at
  once. `⌘P` switches project; the app you are in stays open. Under it are the
  app's own views (for Items: **My items**, **Active**, **Backlog** and the
  rest), your **Saved views**, sections mods add, and **Pinned**.
- The **top bar** shows where you are, who else is here, **Share**, and the
  button for the **right panel**, where **Ask** (`⌘J`) answers about what you
  are looking at, beside its Chat, Inspector, Activity and Comments.
- **Search** (`⌘K`) finds any item, doc, file, run or command; `⌘⇧P` lists
  the commands and `?` the keys ([hotkeys](reference/hotkeys.md)).

**Inbox** collects what needs you: mentions, review requests, agent
messages, tests and automations ([Inbox](features/inbox.md)). **Items** is the
work itself ([Items](features/items.md)), and **Runs** what agents, tests and
merges are doing ([Runs](features/runs.md)).

Plan, Everything, Hosting, Actions, Health checks, Prototypes, Docs and
Running used to be mods; they are part of Items, Files, Apps, Automations,
Prototypes, Docs and Runs now, and old links open the app they became.

On a phone a bar at the bottom has Home, Inbox, Items, Chat and **More** for
the other apps; Yard can be installed there as an app. See [Yard on your
phone](install/phone.md).

To invite people, open **People** in the organization menu, or **Settings**,
**Members**.
