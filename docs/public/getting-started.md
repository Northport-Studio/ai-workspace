---
title: Getting started
slug: getting-started
description: Sign up, set up an organization, invite your team and open your first workspace in Yard.
section: Start
order: 1
updated: 2026-10-15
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

- **Bring things in:** connect a repository, add context to a board (notes,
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
   or **Investigate** (an answer on a board tab of its own, with a chat).
3. **Context**: the chips above the text. **+** picks blocks from any
   board, and **and N pinned** says the board's pinned blocks go along.
   The board button says where a project goes ("New project in
   <board>").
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
on (**Open**). The same composer comes up at the bottom of a board's canvas
when you select blocks there.

A workspace has no overview page of its own: its address opens on Home. Open
a doc from the sidebar to write in it, with the board's chats on the right.
On a doc and a prototype, a **Start work ⌘J** button at the bottom opens
the work composer: see [Boards: docs and files](features/canvas.md).

## Finding your way

The left sidebar lists every place of the workspace, in the same spot on
every page:

- **Home** and **Files**. **Files** opens the
  [Files panel](features/files.md#files-panel) beside the sidebar.
- **Boards**: one row per board, and **+** for a new board. A board
  unfolds under its row into **Docs**, **Prototypes**, **Projects** and
  **Research** (its [investigations](features/investigations.md)), each
  with its count and each folding on its own; the chevron before a board
  unfolds or folds it without opening it. A project that needs you says so.
- Below a line: **Monitors** ("1 failing", else "3 waiting"),
  **Insights**, **Apps** (the number of apps running) and **Feedback**.
- At the foot: **Repositories**, **People**, **Settings**, and the
  runner's state.

**Pinned** lists what you and the board have pinned, blocks and
repositories alike.
**Boards** folds from its header, like a section of a code editor, and
stays folded across reloads. Going to a board or one of its projects
unfolds the way to it. Every doc, prototype, project and research row has a
**⋯** menu: **Start work**, **New chat**, **Open beside**, **Add to the
open composer**, **Copy link**, **Rename**, **Archive** (**Close project** for a project) and more. Drag a
row onto the work composer to add it as context. The Projects and Pinned
pages have no row of their own: open them from Search (**Go to projects**,
**Go to Pinned**).

Drag the sidebar's right edge to make it wider or narrower; a double click
on the edge gives the default width back.

`⌘B` (or `Ctrl+B`) collapses the sidebar to a rail of icons or opens it
again, and the choice is kept across reloads. While it is collapsed,
resting the pointer on the rail's expand button floats the sidebar open
over the page. The keys `1` to `3` go to Home, Work (the projects) and
Monitors. On a phone and in a narrow window,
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
