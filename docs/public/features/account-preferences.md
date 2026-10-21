---
title: Account preferences
slug: features/account-preferences
description: The two steps a new account is shown once, and where to change how Yard looks and what the agent reads when nothing is selected.
section: How-to
group: Connect and configure
order: 25
updated: 2026-10-19
covers:
  - apps/web/src/routes/(app)/onboarding/**
  - apps/web/src/lib/onboarding/**
  - apps/web/src/lib/state/default-context.ts
  - apps/web/src/lib/state/appearance.svelte.ts
  - apps/web/src/lib/account/AppearanceTab.svelte
  - apps/web/src/lib/account/AppearanceFields.svelte
  - apps/web/src/lib/themes/**
  - packages/shared/ui/app/SidebarContainerRow.svelte
  - apps/web/src/lib/account/ContextTab.svelte
  - apps/web/src/lib/account/DefaultContextFields.svelte
  - apps/web/src/lib/workspace/chat-place.ts
  - apps/api/src/lib/chat/context.ts
---

## The first steps of a new account {#first-steps}

After you sign up and confirm your email address, Yard shows two steps
before the app. They come up once per account, in whatever browser you
finish them, and lead on to the page you were going to (the organization
you were invited to, or setting up your own).

1. **Choose how Yard looks**: the theme and the text size.
2. **Choose what the agent reads when nothing is selected**: in a workspace,
   and in a project.

**Continue** and **Back** move between the steps. **Finish setup** saves the
second step and opens the app. **Skip setup**, on either step, opens the
app without saving the second step: the agent then reads what is marked
"the default" below. A theme or text size you chose on the first step stays,
because it applies as you choose it.

Accounts that existed before these steps were added are not shown them.
Everything in them can be changed later in **Account settings**, which you
open from your avatar at the top right.

## How Yard looks {#appearance}

**Account settings**, **Appearance**. These choices are kept in the browser
you make them in, not on your account: another browser or device starts
from the defaults.

- **Theme**: **System** (the default) follows the light or dark setting of
  your device, **Light** is dark text on light surfaces, **Dark** is light
  text on dark grey surfaces.
- **Just for fun**: eleven themes (Windows 98, AI Slop, Minimal, SaaS,
  1990s, 2000s and 2010s web, Terminal, Mac OS X Aqua, Corporate
  enterprise and Extreme minimal) that restyle the whole workspace. They
  change only how Yard looks: the layout, the navigation and what
  everything does stay as they are. SaaS has a light and a dark of its own,
  which follow System, Light and Dark. Some add decoration around the doc
  (the Windows 98 Recycle Bin asks before it deletes a doc), and AI Slop
  changes the tone of the agent's chat replies, never the files it writes.
- **Text size**: **Default** is 16px text, as your browser sets it;
  **Large** makes everything an eighth larger, with 18px text. Your
  browser's zoom and font size settings work as well.

## What the agent reads when nothing is selected {#default-context}

**Account settings**, **Agent context**. This is the context of a request
you send in the chat without selecting blocks first. It is kept on your
account, for every workspace you are in, and applies to the messages you
send: someone else in the same chat has their own setting. A selection
always wins over it, and pinned blocks are part of every request either
way.

On a workspace's docs and canvases, and on its other pages (files,
monitors and so on):

- **Only pinned blocks** (the default): the blocks marked Pinned, and
  nothing else until you select more.
- **The whole workspace**: every block on its canvases and docs that you
  may open, and every repository connected to it. The agent gets the list of
  blocks with where each one's file is; the text of pinned notes is passed
  in full, and it opens the others as it needs them.

In a project:

- **The whole project** (the default): the spec, the linked blocks and the
  project's files.
- **Only pinned blocks**: the pinned blocks of the workspace and the
  project's spec. Pinned blocks you left out on the project's page stay
  left out.

The line above the chat's composer says which one applies: for example
"Context: the whole workspace, until you select blocks" on a doc or a canvas, or
"Context: pinned and the spec, and what you select" in a project. See
[chat](chat.md#context).

The setting is not used where the context is fixed by the page: a
[stat's or a prototype's own chat](chat.md#pages-with-their-own-chat), an
[investigation](investigations.md), a message sent together with a monitor
or stats, and the turns that write a spec or carry it out. A project's chat
also reads the whole project until the project is started, and while it
waits for your answer to a question (those always read everything linked
to the project).
