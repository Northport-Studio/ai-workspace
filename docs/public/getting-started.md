---
title: Getting started
slug: getting-started
description: Sign up, set up an organization, invite your team and open your first workspace in Yard.
section: Start
order: 1
updated: 2026-12-12
covers:
  - apps/web/src/routes/(auth)/**
  - apps/web/src/routes/(app)/setup/**
  - apps/web/src/lib/state/setup.svelte.ts
  - apps/web/src/lib/onboarding/**
  - apps/web/src/lib/workspace/nav.svelte.ts
  - apps/web/src/lib/workspace/AppTopBar.svelte
  - apps/web/src/lib/workspace/layout.ts
  - apps/web/src/lib/workspace/layout.svelte.ts
  - packages/shared/ui/app/PaneTabs.svelte
  - apps/web/src/lib/settings/settings-menu.ts
  - apps/web/src/lib/workspace/places.ts
  - apps/web/src/lib/workspace/SidebarHost.svelte
  - apps/web/src/lib/workspace/nav-bulk.svelte.ts
  - packages/shared/ui/app/Sidebar.svelte
  - packages/shared/ui/app/FirstRun.svelte
  - apps/web/src/routes/(app)/*/w/*/+page.svelte
  - apps/web/src/routes/(app)/*/w/*/projects/**
---

## Create an account

Go to **Sign up** and enter your name, email address and a password (at
least 10 characters), or sign up with GitHub. Confirm the address with the
code Yard emails you. If someone invited you,
open the link in their invitation instead: after you confirm your address
you join their organization straight away. When the invitation was sent to
one address, the signup form fills it in for you.

A new account is then shown two steps once: how Yard looks, and what the
agent reads when nothing is selected. Choose, or press **Skip setup**; both
are in Account settings afterwards. See
[account preferences](features/account-preferences.md).

Yard may be in **early access**: the sign-up form then says **Join early
access**, and after you confirm your address you see "You're on the early
access list" until the Yard team lets you in; **Check again** looks
whether you are in yet. You get an email when you are. An invitation skips
the wait.

## Set up your organization

The first time you sign in, **Get started** walks you from an empty account
to a first project, in this order. The list beside the steps shows where
you are; your picks are kept if you leave and come back, and every step can
be changed later in **Settings**.

1. **Workspace**: the organization's name, its address
   (`useyard.app/<your-org>`), the workspace's name and who joins (invite
   by email or copy an invite link).
2. **Your tools**: what your team already uses, by group: **Code** (GitHub,
   GitLab or **None**), **Tasks** (Jira, Linear), Chat, Design, Payments,
   Data, Monitoring. Each group has **None** and **+ Other…** for a tool not
   listed. Below them, Yard's own features are listed as on, each with a
   switch.
3. **Computer**: where agents run. Add this computer with
   [Yard Desktop](install/desktop.md), a server with one command, or use
   Yard's cloud computer when it is offered. The step shows it coming online,
   and the workspace is made on it when you go on.
4. **AI**: sign in to Claude, ChatGPT (Codex) or Cursor on that computer.
   Teammates connect theirs under **Account settings**, **Agents**.
5. **Custom tools** (only when you picked one Yard has no mod for): **Ask an
   agent** has an agent read the tool's API docs and say whether a mod is
   worth building, what it would do and what keys it needs. It writes
   nothing until you answer yes in its chat; then it writes the mod as a
   [draft](mods/drafts.md). See [Make a mod with AI](mods/make-with-ai.md). This needs a computer and an AI, so it comes
   after them.
6. **Set up mods**: each picked mod's own setup (for GitHub, installing the
   Yard GitHub App; for Jira, its site and key). Each can be skipped to
   later.
7. **First project**: start from a task of your task tool, from a
   repository, or in an **empty folder**. With **None** for code the agent
   works in a plain folder with no version control; download it any time
   from the project's **Files** tab (a folder's menu has **Download as zip**).

## Connect a computer {#connect-a-runner}

A workspace needs a computer: the machine where its files, containers and
agents live. An organization admin adds one from **Computers** in the
workspace sidebar. Yard shows a one-line command with a token to run on
the machine; once it connects, the computer shows as online and new workspaces
can use it. If the machine is already a Yard computer, the same dialog also
gives a command that adds your organization to it instead of installing a
second one. [Connect a computer](install/runner.md) has the details.

## Open a workspace

From the workspace switcher at the top of the sidebar,
which lists each workspace with how many open projects it has ("3 active
projects") and its repositories, choose **New workspace**, give it a
name, pick the computer it lives on (and whether it may use the computer's GPU)
and, when the organization has several, the storage bucket.

## Your first workspace

A new workspace opens on three things: **A machine** where the agents run, **An agent** (your
Claude, Codex or Cursor account) and **Your repositories**, which are the only ones agents work
in. A done row says what it is; the next open one has the filled button. **Not now** goes
straight to Home.

Home then asks **What needs doing?** Describe it, paste an error, or drag in anything you are
reading, pick what it starts as (a project or a prototype, for example) and whether to write a spec
first, and choose **Start** or **Create empty**. Type `@` to add context and `/` for the rest.
Under the box, **Needs you** lists what waits for you, each with its one action, and **Recent
files** your unfinished tabs and what you opened lately.

## Finding your way

One sidebar and the open tabs above the work are the frame. A tab you only pass through, shown in
italics, gives way to the next place you open. To keep it, click its row or tab again, double-click
it, or write in it.

The work can be split into up to four panes, each with its own tabs. Every screen of the workspace is a tab, a mod's
page (Tickets, Studio, Running…) too. Drag a tab, a sidebar row, a chat, a project, a ticket or a link to a screen onto
a pane: near its left or right edge it opens in a new column, near its top or bottom in a new row, in its middle as a
tab of that pane, and on the line between two panes in a new pane there. A pane's `⋯` menu can:

- split the pane right or down, or move the tab to a new pane
- zoom in, zoom out, or go back to 100 % (`⌘+`, `⌘−`, `⌘0` act on the focused pane)
- reload the pane, or open it in a new window
- close the other tabs, close the pane, or reset the layout

A zoomed pane shows its zoom beside its tabs, and clicking it goes back to 100 %. This browser remembers each
pane's zoom.

- The **workspace switcher** is at the top. It also shows the computer and its state.
- The **context box** above New project gathers what you drag into it from anywhere: docs,
  prototypes, repositories, pull requests, branches, issues, files. It shows while you drag, even
  empty. Its menu starts a project with it, attaches it to a project or doc, pins it all or clears
  it, and its grip drags all of it at once (into a doc it becomes one group of references).
- **New** (`⌘J`) opens the composer on Home, with your context in it.
- The places: **Search** (`⌘K`, over everything, files included), **Home** (one composer, what
  needs you, and your recent files), **Inbox** and **Everything** (every doc, prototype, sheet,
  repository, file and upload in one list; links to the old Files and Search pages open it). See
  [Everything](features/everything.md).
- Under them, sections you can fold, move and hide:
  - **Recents** lists the last things you opened, of any kind.
  - **Projects** lists the open projects, each with its state in a word (asks, working, ready,
    merged, draft); **Show all** unfolds the rest in place, and the heading opens the full list. Drop
    something on a project row to add it to that project's context; the toast has **Undo**. See
    [Drag in context](context/drag-in.md).
  - **Messages** lists your conversations with people, unread first, and **Unread** what is new in
    what you follow.
  - **Docs** lists the workspace's docs while the Docs mod is on; the **+** on its heading makes a
    new doc, and **All docs** opens them in Everything.
  - A mod can add a section of its own (see [Mods](mods/mods.md)).
- At the foot, **Mods**, **Computers**, **Agents**, **Workspace settings** and **More in
  workspace** (`⋯`), which holds Calendar, Plan, Pinned, Actions, Prototypes, Manage repositories,
  Monitors, Insights, Apps, Feedback, History, making a doc or a sheet, **Customize sidebar**,
  People and Settings. A Yard feature that is turned off ([Mods by Yard](mods/by-yard.md)) leaves
  this menu.
- The **account row** has your menu, theme and notifications. The bell counts only what you have
  not seen: opening the page a notification points at (a project, a run, a monitor) marks it read,
  in every tab, and one that arrives for the page you are looking at comes in read, without a toast.
  Each notification shows its workspace, project and the tab it opens, with the first lines of
  what happened.

Tabs reopen where you left them, with the selection and unsent text, per person and browser.
Drag a row, tab or chip onto a chat, tab, the context box or a sidebar project to attach it; a target
says what a drop will do.

A project opens as a pane: its work at the left and its chat as a column at the right, which you can drag
wider or fold to a slim rail. The work tabs are Overview, Plan, Changes, Screens, Sheet, Files, Apps,
Chat and Mods, each when it applies; the project menu opens All context and Crew. One button says
the next step. The chat button at the bottom right lists your chats; a person or a group opens as a
chat box docked beside it.

On a phone the sidebar is a drawer, tabs scroll, and a bar at the bottom has Home, Inbox,
Everything, Chats and Search.

**Invite** is under More → People and in a doc's header.

