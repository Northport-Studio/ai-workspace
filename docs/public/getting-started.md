---
title: Getting started
slug: getting-started
description: Sign up, set up an organization, invite your team and open your first workspace in Yard.
section: Start
order: 1
updated: 2026-10-09
covers:
  - apps/web/src/routes/(auth)/**
  - apps/web/src/routes/(app)/setup/**
  - apps/web/src/lib/state/setup.svelte.ts
  - apps/web/src/lib/workspace/nav.svelte.ts
---

## Create an account

Go to **Sign up** and enter your name, email address and a password (at
least 10 characters), or sign up with GitHub. Confirm the address with the
code Yard emails you. If someone invited you,
open the link in their invitation instead: after you confirm your address
you join their organization straight away. When the invitation was sent to
one address, the signup form fills it in for you.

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

From the workspace switcher in the top bar, choose **Create workspace**, give it a
name, pick the runner it lives on (and whether it may use the runner's GPU)
and, when the organization has several, the storage bucket. The workspace
opens on its board. From there:

- paste or drop in images, files and links, or start a note;
- add a repository from the toolbar;
- invite people to the workspace from **Share**;
- select the blocks that describe a task and choose **Write spec** to
  start a project.

Your avatar at the top right opens the account menu: **Account settings**,
**Appearance**, **Organisation settings** (for admins) and **Sign out**.
Account settings (Profile, Appearance, Security, Email, Agents, GitHub,
Integrations, API keys) open as a dialog over the page you are on; old
`/account/…` links open it on the dashboard.
On organization pages the top bar has the **Runners**, **Hosters** and
**Settings** menus; a runner in the **Runners** menu opens its settings as
a dialog, also over the page you are on. In a workspace the top bar has
**Projects** and **Files**, and **Workspace settings** holds the
workspace's own settings. The left sidebar lists the workspace's
**Boards** (with **New board**) and its projects; `⌘B` (or `Ctrl+B`)
collapses it to a rail or opens it again, on every page, and the choice is
kept across reloads. **Send feedback** is at the right end of the footer. **Search** (`⌘K`, or `Ctrl+K`) searches the workspace's
projects, blocks, settings and actions ([hotkeys](reference/hotkeys.md)).

[Board basics](tutorials/canvas-basics.md) and [your first
project](tutorials/first-project.md) walk through both.
