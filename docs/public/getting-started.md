---
title: Getting started
slug: getting-started
description: Sign up, set up an organization, invite your team and open your first workspace in Yard.
section: Start
order: 1
updated: 2026-10-14
covers:
  - apps/web/src/routes/(auth)/**
  - apps/web/src/routes/(app)/setup/**
  - apps/web/src/lib/state/setup.svelte.ts
  - apps/web/src/lib/workspace/nav.svelte.ts
  - apps/web/src/lib/workspace/places.ts
  - apps/web/src/lib/workspace/WorkspaceNavHost.svelte
  - packages/shared/ui/app/WorkspaceNav.svelte
  - apps/web/src/lib/workspace/GettingStarted.svelte
  - apps/web/src/lib/workspace/getting-started.ts
  - apps/web/src/routes/(app)/*/w/*/home/**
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

Yard may be in **early access**: the sign-up form then says **Request
early access**, and after you confirm your address you see "You're on the
early access list" until an administrator lets you in. You get a "You're
in" email when they do. An invitation skips the wait.

## Set up your organization

The first time you sign in, Yard walks you through five steps. Every one of
them can be changed later in **Settings**.

1. **Organization**: its name and the address it lives at
   (`useyard.app/<your-org>`).
2. **GitHub**: install the Yard GitHub App on the account that owns your
   repositories. You can skip this and do it later under **Settings**,
   **Repositories**.
3. **Storage**: where workspace files are backed up (Cloudflare R2, Amazon
   S3 or storage Yard manages) and how long deleted projects and archived
   workspaces are kept. Bucket credentials are entered later under
   **Settings**, **Storage & git**.
4. **Models**: connect an agent. Agents run with each person's own account,
   inside containers: sign in to the one you use (Claude Code, Codex or
   Cursor); teammates connect theirs under **Account settings**, **Agents**.
5. **Invite team**: send invitations by email or copy an invite link.

## Connect a runner

A workspace needs a runner: the machine where its files, containers and
agents live. An organization admin registers one from the **Runners** menu
in the top bar. Yard shows a one-line command with a token to run on
the machine; once it connects, the runner shows as online and new workspaces
can use it. [Connect a runner](install/runner.md) has the details.

## Open a workspace

From the switcher at the left of the top bar (your organisation and workspace),
which lists each workspace with how many open projects it has ("3 active
projects") and its repositories, choose **New workspace**, give it a
name, pick the runner it lives on (and whether it may use the runner's GPU)
and, when the organization has several, the storage bucket.

## Your first workspace

A new workspace opens on **Home**, which shows **Get started with
<workspace>** until you hide it or finish it: ten small things a workspace
does, one of each, with "2 of 10 done" at the top.

- **Bring things in:** connect a repository, add context to a board (notes,
  screenshots, documents, links), invite someone.
- **Ask for something:** work now, write a spec, prototype, investigate.
- **Keep it running:** add a monitor, read your numbers, host an app.

Each row has one button that opens the real place for it, and a row is done
when the workspace holds what it describes, not when you press its button.
Only the first open row has the filled button. **Hide the guide** puts it
away for everyone; **Show the quick start** in the workspace menu of the top
bar brings it back. See [the guide](features/stats.md#quick-start).

With the guide hidden or done, Home asks **What do you want to do?** with
one field:

1. **Context**: your pinned blocks, as chips. Remove one to leave it out of
   this request, or choose **Edit context** to pick blocks from any board.
2. Say what you want in the text field.
3. Choose what you get: **Work now** (an agent starts at once in its own
   branch), **Write a spec** (a plan to edit before any code is written),
   **Prototype** (screens to review) or **Investigate** (an answer on a
   board tab of its own, with a chat).
4. Press the button, which reads **Start work**, **Write spec**, **Build
   prototype** or **Investigate**. There is no dialog: you land on the
   project, the spec, the prototype or the investigation.

Under the field, **Needs you** lists the projects that wait for an answer
(**Answer**) or are done and wait for a review (**Review**), and **In
progress** lists the projects and investigations an agent is working on
(**Open**). The same field is at the bottom of a board when you select
blocks there; see [the board](features/canvas.md#the-request-field).

A workspace's board opens on an overview of its docs and projects, with the composer at the bottom to start from what you tick; open a doc to get the board's files by kind in the side nav, a composer floating over the doc, and the chats on the right: see [Boards: docs and files](/docs/features/canvas).

## Finding your way

The left sidebar lists every place of the workspace, in the same spot on
every page:

- **Home**.
- **Boards**: one row per board, and **+** for a new board. The open board
  unfolds under its row with its docs and its open
  [investigations](features/investigations.md); the chevron before a board
  unfolds or folds it without opening it.
- **Work**: **Projects** ("2 need you" when agents wait for an answer),
  **Monitors** ("1 failing", else "3 waiting"), **Insights**, **Apps**
  (the number of apps running), **Feedback**, **Pinned** and **Files**.
- At the foot: **Repositories** and **People** with their counts,
  **Settings**, and the runner's state, "Runner connected" or "Runner
  offline".

**Boards** and **Work** fold from their headers, like the sections of a code
editor, and stay folded across reloads; a folded Work still says what needs
you. The chevron of the **Projects** row unfolds the projects under it,
grouped **Needs you**, **Working** and **Ready**, one line each, and **All
projects** at the end (or the Projects label itself) opens the Projects
page. Rest the pointer on a project, or reach it with the keyboard, to see
its state in a card beside the sidebar: its steps, agent, changes, checks
and last update. On a touch screen the **ⓘ** of a row opens the same card
as a sheet. Opening a project unfolds Projects by itself.

Drag the sidebar's right edge to make it wider or narrower; a double click
on the edge gives the default width back.

`⌘B` (or `Ctrl+B`) collapses the sidebar to a rail of icons or opens it
again, and the choice is kept across reloads. The keys `1` to `4` go to
Home, the board, Projects and Monitors. On a phone and in a narrow window,
**☰** at the top left opens the same sidebar as a drawer.
On a computer the switcher lists your organisations at its left and the
workspaces of this one at its right. Rest the pointer on another
organisation (or move to it with the arrow keys) to see its workspaces
without leaving the page; click one of them to go there, or click the
organisation to open its list of workspaces.

**Repositories** opens the workspace settings on the list of connected
repositories, with **Add a repository**. **People** opens the share dialog,
and so does **Invite** in the top bar. The faces beside it are the people
who have the workspace open: rest the pointer on one to see where they are,
and **Go to** follows them there. On a phone the faces are one pill that opens
**Here now**, with **Invite people** at its foot.

The top bar shows the runner only when it matters: a red **Runner offline**
chip while it is away, a yellow **Connection lagging** chip while it does
not answer in time (both with a **Read-only** badge: nothing can be changed
until it recovers), or a yellow **Runner busy** chip while it is close to a
limit. The chip opens what
that means, **Check again**, and the runner's settings. On a phone it is a
strip under the top bar. A healthy runner is shown in the footer only.

The bell shows how many notifications are unread; its panel filters them by
**Unread**, **All** and **Needs you**.

Your avatar at the top right, with your organisation's tile on it, opens the
account panel: you, your organisation with your role, its plan and seats and
its **Members**, **Runners**, **Billing** and **Settings** (the last two for
admins), then **Profile and account**, **Notification settings**,
**API tokens and agents**, the theme, **Docs**, **Keyboard shortcuts**,
**Send feedback** and **Sign out**.
Account settings (Profile, Appearance, Agent context, Security, Email,
Agents, GitHub, Integrations, API keys) open as a dialog over the page you are on; old
`/account/…` links open it on the dashboard. Organization settings (General,
Members, Billing, Repositories, Models, Integrations, Storage & git, and for
admins Usage and API keys) open the same way, from the switcher, the
account panel, the **Settings** menu or Search; a link to
`/<organization>/settings/<section>` opens that section over the
organization's list of workspaces.
On organization pages the top bar has the **Runners** and **Settings**
menus; a runner in the **Runners** menu opens its settings as
a dialog, also over the page you are on. **Files** is in the footer, and
**Send feedback** is at its right end. **Search** (`⌘K`, or `Ctrl+K`)
searches the workspace's projects, blocks, settings and actions
([hotkeys](reference/hotkeys.md)).

A workspace you have been to before opens on the place you were last, kept
per browser.

[Board basics](tutorials/canvas-basics.md) and [your first
project](tutorials/first-project.md) walk through both.
