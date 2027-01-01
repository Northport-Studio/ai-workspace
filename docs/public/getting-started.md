---
title: Getting started
slug: getting-started
description: Download Yard for desktop, sign up, name your organization and open your first project on your own computer, with nothing else to set up.
section: Start
order: 1
updated: 2027-01-01
covers:
  - apps/web/src/routes/(auth)/**
  - apps/web/src/routes/(app)/onboarding/**
  - apps/web/src/routes/(app)/setup/**
  - apps/web/src/routes/(app)/connect/**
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

Yard needs three things to start: an account, an organization and a machine
where projects keep their files and agents work. The quickest machine is the
computer you are on. Nothing else is needed: no GitHub, no hosting, no cloud
account. Repositories, backups and hosting are optional, each under
**Settings**, when a project needs them.

## Three ways to use Yard {#modes}

Yard for desktop asks which Yard to use on its first screen (**Yard server:
… · Change**). You can change it later in **Settings → Server**.

- **This computer**: everything runs here: Yard itself, your accounts and
  your projects. Online update checks are off until you enable them in Settings → About.
  Your local server is reachable only from this computer, at
  `http://127.0.0.1:8080`. You can add other computers as runners later: run
  the server so they can reach it ([A server](computers/server.md)) and
  [connect them](computers/another-computer.md).
- **Yard online**: the official Yard at useyard.app, the default. Open it
  from any device, your phone included. Your projects still run on your own
  computers, and the ones you make **Primary** keep their files in step with
  each other ([How machines stay in step](computers/machines.md#peer-sync)).
- **Your own server**: a Yard your team or company runs on another machine
  ([A server](computers/server.md)). Enter its address; the app checks that
  it answers before switching.

Each one has its own accounts, so you sign in again after switching. The
rest of this page uses Yard online; the steps are the same on the others.

## The short way: Yard for desktop {#desktop}

1. [Download Yard for desktop](install/desktop.md#download) and open it. It
   says **Yard is installed**.
2. Press **Connect**. Your browser opens on a page with a code; check that it
   matches the one the app shows.
3. No account yet? Sign up on that page (see [below](#create-an-account)),
   then come back to it. Keep **Keep projects and run agents on it** and
   **Only me** on, and press **Connect**. The page says the machine finishes
   by itself and offers **Set up your organization**.
4. The app gets this computer ready. When it needs something it lacks (most
   often Docker), it shows **Getting this computer ready** with an
   **Install** or **Start** button for each missing piece, then **Finish
   setting up**. See [Yard for desktop](install/desktop.md).
5. In the browser, **Set up your organization** opens
   [New organization](#set-up-your-organization). Its **This computer** step
   is already done.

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

A new account is shown two steps once:

1. **Choose how Yard looks**: the theme (System, Light or Dark), the text
   size (Compact or Comfortable) and the font (Default, Atkinson Hyperlegible
   or Dyslexia-friendly).
2. **Where to start**: **Start a new organization**; **Connect this
   computer** when you came from the desktop app's code page; or **Join where
   I was going** when an invitation brought you.

**Finish setup** saves your picks and goes where you chose; **Skip setup**
goes on without them. Appearance can be changed later under **Settings**,
**Appearance**, and what the agent reads by default under **Agent context**.
See [account preferences](features/account-preferences.md).

## Set up your organization

**Start a new organization** opens **New organization**, three short steps.
Only the name is required; your answers are kept if you leave and come back.

1. **Organization**: its name, its address (`useyard.app/<your-org>`) and
   the name of its **First project** (the organization's name and "project"
   if you leave it empty). People are invited later, from the organization's
   home.
2. **This computer**: the machine the project lives on. If you connected
   with Yard for desktop it shows **Connected** and you go on. Otherwise the
   step shows how to connect one: download Yard for desktop and press
   **Connect**, or run one `yard connect` command on a server. The step moves
   on by itself as soon as the machine is online. **Skip for now** lets you
   look around first; the project is made once a machine is connected.
3. **Agent**: sign in to Claude, ChatGPT (Codex) or Cursor on that machine,
   in the terminal the step opens. **Skip for now** starts without one: items,
   docs and files work without an agent. Sign in later under **Settings**,
   **Agent accounts**.

The last button says **Create** *your project* **and open it** when a machine
is connected: the project is made on it, with its files stored on that
machine, and opens on its **Items**. Without a machine it says **Open**
*your organization* and opens the organization's home.

## The organization's home {#org-home}

Until the organization is set up, its home (`/<org>/all`) shows **Get
started**, a checklist with one next step highlighted:

| Step | Done when | Its button |
| --- | --- | --- |
| **Connect this computer** | a machine of yours or the organization's is online | **Connect a machine** (Settings → Machines) |
| **Create your first project** | the organization has a project | **New project** |
| **Sign in to an agent** | you have an active agent account | **Sign in** (Settings → Agent accounts) |
| **Invite your team** (optional) | someone else joined | **Invite** (Settings → Members) |

The checklist goes away once the three required steps are done.

## Connect a machine {#connect-a-runner}

A project needs a machine: the computer where its files, containers and
agents live. Yard for desktop adds the computer you are on
([above](#desktop)). An organization admin adds a shared one under
**Settings**, **Machines** (**Computers** in the organization menu at the top
of the sidebar goes there) with **Add a machine**: Yard shows a one-line
command to run on it; once it connects, it shows as online and projects can
use it. See [Machines](computers/machines.md) and [Connect a
computer](install/runner.md).

## Open a project

The organization's home (`/<org>/all`) shows a card per project, what is
shared with you, the org's agents, the next automation runs and its machines.
With no project yet it shows the [Get started checklist](#org-home) instead
of project cards.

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

Old links to Plan, Everything, Hosting, Actions, Health checks and Running
open the app they are part of now: Items, Files, Apps, Automations and Runs.

On a phone a bar at the bottom has Home, Inbox, Items, Chat and **More** for
the other apps; Yard can be installed there as an app. See [Yard on your
phone](install/phone.md).

To invite people, open **People** in the organization menu, or **Settings**,
**Members**.
