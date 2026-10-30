---
title: Getting started
slug: getting-started
description: Sign up, set up an organization, invite your team and open your first workspace in Yard.
section: Start
order: 1
updated: 2026-10-28
covers:
  - apps/web/src/routes/(auth)/**
  - apps/web/src/routes/(app)/setup/**
  - apps/web/src/lib/state/setup.svelte.ts
  - apps/web/src/lib/workspace/nav.svelte.ts
  - apps/web/src/lib/workspace/AppTopBar.svelte
  - apps/web/src/lib/settings/settings-menu.ts
  - apps/web/src/lib/workspace/places.ts
  - apps/web/src/lib/workspace/WorkspaceNavHost.svelte
  - apps/web/src/lib/workspace/nav-bulk.svelte.ts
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

Yard may be in **early access**: the sign-up form then says **Join early
access**, and after you confirm your address you see "You're on the early
access list" until the Yard team lets you in; **Check again** looks
whether you are in yet. You get an email when you are. An invitation skips
the wait.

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
can use it. If the machine already runs a runner, the same dialog also
gives a command that adds your organization to it instead of installing a
second one. [Connect a runner](install/runner.md) has the details.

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

- **Bring things in:** connect a repository, add context to a doc (notes,
  screenshots, documents, links), invite someone.
- **Ask for something:** work now, write a spec, prototype, investigate.
- **Keep it running:** add a monitor, read your numbers, host an app.

Each row has one button that opens the real place for it, and a row is done
when the workspace holds what it describes, not when you press its button.
Only the first open row has the filled button. **Hide the guide** puts it
away for everyone; **Show the quick start** in the workspace menu of the top
bar brings it back. See [the guide](features/stats.md#quick-start).

With the guide hidden or done, Home asks **What do you want to work on?**
with the [work composer](features/canvas.md#work-composer):

1. Say what you want in the text box.
2. Choose a mode: **Ask** (an answer in a chat), **Work** (an agent starts
   a project in its own branch; turn on **Create a spec first** for a plan
   to edit before any code is written), **Prototype** (screens to review)
   or **Investigate** (an answer in a doc of its own, "Investigate: …", with a chat).
3. **Context**: the chips above the text. **+** picks blocks from any
   canvas; your sidebar's **Pinned** items go along as one chip you can
   open and leave out. Nothing else goes along by itself.
4. Press the button, which reads **Start work**, **Start with a spec**,
   **Ask**, **Build prototype** or **Investigate**, or `⌘/Ctrl+Enter`.
   There is no dialog: you land on the chat, the project, the spec, the
   prototype or the investigation.

What you write there is kept as you move around: `⌘J` (or `Ctrl+J`) opens
the same draft in a floating **Start work** composer on any page of the
workspace. While the guide is open, its **Ask for something** rows bring
the composer up over the guide with that mode chosen.

Under the composer, **Needs you** lists the projects that wait for an
answer (**Answer**) or are done and wait for a review (**Review**), and
**In progress** lists the projects and investigations an agent is working
on (**Open**). The same composer comes up at the bottom of a canvas
when you select blocks there.

A workspace has no overview page of its own: its address opens on Home. Open
a doc from the sidebar to write in it, with its chats on the right.
On a doc and a prototype, a **Start work ⌘J** button at the bottom opens
the work composer: see [Docs, prototypes and canvases](features/canvas.md).

## Finding your way

The left sidebar is in the same spot on every page, in two parts: a narrow
**rail of places**, and beside it **one list** with what is in the place you
are in.

- The rail: **+** (**Start work**, `⌘J`) at the top, then **Home**,
  **Work**, **Library**, **Chats**, **Files**, **Live** and **Feedback**.
  At its foot: **Repositories**, **People** and **Settings** (a dot on it
  says whether the runner is connected). A badge on a place keeps what needs
  you in sight whatever the list shows: how many things wait for you on
  Home, how many projects are at work on Work, unread messages on Chats, new
  entries on Feedback, and a red mark on Live while a monitor fails.
- **Home**'s list: **Needs you** (projects, prototypes, docs and goals that
  wait for an answer, each saying what it waits for), **Pinned** and
  **Recent**, with the **Workspace chat** last.
- **Work**'s list: the open projects by what they wait for (**Needs you**,
  **Working**, **Ready to merge**, **Drafts**), each with a second line,
  **All** or only **Mine**, and a link to the closed projects.
- **Library**: goals, docs (with their
  [investigations](features/investigations.md) under **Research**),
  prototypes and canvases. Each kind shows a few rows and an **All n** link
  to its page; type in **Filter the library** (or press `/`) or pick a kind
  to see all of it. **+** makes a new doc, prototype, canvas or goal. There
  are no boards: see [where boards went](features/canvas.md#boards).
- On a canvas the list is that canvas: **Find on this canvas** and its
  blocks (**On this tab**), with a link back to the Library.
- **Live**: the monitors (failing ones first), the apps and the insights.
- **Chats**: the workspace chat and the chats with unread messages.
  **Files**: your pinned files. **Feedback**: the inbox by source and state.

**Pinned** lists what you have pinned to the sidebar, docs, blocks and repositories alike.
Each section of a list folds from its header, like a section of a code
editor, and stays folded across reloads. Every doc, prototype, project, research and goal row has a
**⋯** menu: **Start work**, **New chat**, **Open beside**, **Add to the
open composer**, **Open in new tab**, **Copy link**, **Rename**, then **Archive** (**Close project** for a project, **Pause** and **Close goal** for a goal) and **Delete…**, which asks first. A right-click on the row
opens the same menu where you clicked, and so does a right-click on a card of the Docs, Prototypes and Canvases
pages, a project on the Projects page, an app, a stat or a feedback entry; hold Shift for the browser's own menu.
Every item menu keeps that order, with **Delete…** last, in red. Drag a
row onto the work composer to add it as context. The Projects page also
opens from Search (**Go to projects**).

**⌘-click** (Ctrl-click) or **Shift-click** rows of a list to select several
of them; a plain click still opens a row. On a phone or tablet, hold a
finger on a row (or choose **Select** in its ⋯ menu): it is selected, and
until the selection is cleared a tap on another row of that list selects it
or takes it out instead of opening it. A bar under the list says how many
are selected and offers what can be done to them together, each action only
when it applies (with how many it takes in brackets when that is not all):

| List | Together |
| --- | --- |
| Goals | Pause, Resume, Close, Delete |
| Docs | Start work with them, Pin, Archive, Restore, Delete |
| Prototypes, Canvases | Start work with them, Pin, Delete |
| Pinned | Start work with them, Unpin |
| Repositories | Start work with them, Pin |
| Work | see [several projects at once](features/projects-and-specs.md#several-projects-at-once) |

Close and Delete ask first. After deleting docs or prototypes, **Undo** on
the message that says so brings them back, pages and all, while the canvas
that kept them is still open. The selection stays in one list: selecting in
another list starts a new one, and **Clear** ends it.

Drag the list's right edge to make it wider or narrower; a double click
on the edge gives the default width back.

`⌘\` (or `Ctrl+\`; `⌘B` and `Ctrl+B` too) hides the list, leaving the rail
with its badges, or shows it again; the choice is kept across reloads. A
place of the rail shows the list again too, and clicking the place you are
in hides or shows its list without leaving the page. Hold a dragged row over a place
of the rail to open it and drop the row on its list. The keys `1` to `3` go
to Home, Work (the projects) and Monitors. On a phone and in a narrow window,
**☰** at the top left opens the rail and the list as a drawer.
The top bar is the same on organisation, workspace and admin pages. On a
computer the switcher lists your organisations at its left and the
workspaces of this one at its right. Rest the pointer on another
organisation (or move to it with the arrow keys) to see its workspaces
without leaving the page; click one of them to go there, or click the
organisation to open its list of workspaces. On the instance admin pages it
says **Instance admin** and lists your organisations to go back to.

**Repositories** opens the workspace settings on the list of connected
repositories, with **Add a repository**. **People** opens the share dialog,
and so does **Invite** in the top bar. The faces beside it are the people
who have the workspace open: rest the pointer on one to see where they are,
and **Go to** follows them there. On a phone the faces are one pill that opens
**Here now**, with **Invite people** at its foot.

The runner is always in the top bar, as a pill with a status dot after the
switcher: the workspace's runner, or on organisation pages how many runners
the organisation has. It turns red with how long it has been away while the
runner is offline, and yellow while the connection lags (both with a
**Read-only** badge: nothing can be changed until it recovers) or while it is
close to a limit. Its card shows how busy the machine is (CPU, memory,
disk), hosting and how many workspaces it carries, **Runner settings**,
**Move workspace…** (for the workspace's owner), **Check again** while it is
in trouble, and the organisation's other runners with **All runners**. On a
phone the runner shows only when it is in trouble, as a strip under the top
bar.

The bell shows how many notifications are unread; its panel filters them by
**Unread**, **All** and **Needs you**.

**Settings** in the top bar has one entry per scope: this workspace, its
runner (on organisation pages, each of the organisation's runners), the
organisation, your account, and for instance admins **Instance admin**. It
opens on the scope of the page you are on; **Find a setting** searches every
scope ("billing", "ports", "theme"). Each entry opens that settings dialog
over the page you are on.

Your avatar at the top right, with your organisation's tile on it, opens the
account panel: you, your organisation with your role, its plan and seats (on
a phone also its **Members**, **Runners**, **Billing** and **Settings**, the
last two for admins), then **Profile and account**, **Notification settings**,
**API tokens and agents**, the theme, **Docs**, **Keyboard shortcuts**,
**Send feedback** and **Sign out**.
Account settings (Profile, Appearance, Agent context, Security, Email,
Agents, GitHub, Integrations, API keys) open as a dialog over the page you are on; old
`/account/…` links open it on the dashboard. Organization settings (General,
Members, Billing, Repositories, Models, Integrations, Storage & git, and for
admins Usage and API keys) open the same way, from the **Settings** menu,
the organisation's switcher or Search; a link to
`/<organization>/settings/<section>` opens that section over the
organization's list of workspaces. A runner's settings open as a dialog over
the page you are on too, from the runner pill or the **Settings** menu.
**Files** is in the footer, and
**Send feedback** is at its right end. **Search** (`⌘K`, or `Ctrl+K`)
searches the workspace's projects, blocks, settings and actions
([hotkeys](reference/hotkeys.md)).

A workspace you have been to before opens on the place you were last, kept
per browser.

[Canvas basics](tutorials/canvas-basics.md) and [your first
project](tutorials/first-project.md) walk through both.
