---
title: Account preferences
slug: features/account-preferences
description: The two steps a new account is shown once, and where to change how Yard looks, what the agent reads when nothing is selected, and when pasted text becomes a file.
section: How-to
group: Connect and configure
order: 25
updated: 2026-12-11
covers:
  - apps/web/src/lib/workspace/sidebar-sections.ts
  - apps/web/src/lib/workspace/sidebar-host.svelte.ts
  - apps/web/src/routes/(app)/onboarding/**
  - apps/web/src/lib/onboarding/**
  - apps/web/src/lib/format/default-context.ts
  - apps/web/src/lib/state/appearance.svelte.ts
  - apps/web/src/lib/account/AppearanceTab.svelte
  - apps/web/src/lib/account/AppearanceFields.svelte
  - packages/shared/ui/app/SidebarContainerRow.svelte
  - apps/web/src/lib/account/ContextTab.svelte
  - apps/web/src/lib/account/DefaultContextFields.svelte
  - apps/web/src/lib/workspace/chat-place.ts
  - apps/api/src/lib/chat/context.ts
  - apps/web/src/lib/account/ComposerTab.svelte
  - apps/web/src/lib/account/composer-tab.svelte.ts
  - packages/shared/src/paste-as-file.ts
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
  text on dark grey surfaces. A browser that had one of the former
  "Just for fun" themes selected now shows Light, or Dark for Terminal.
- **Text size**: **Default** is 16px text, as your browser sets it;
  **Large** makes everything an eighth larger, with 18px text. Your
  browser's zoom and font size settings work as well.

## What the agent reads when nothing is selected {#default-context}

**Account settings**, **Agent context**. This is the context of a request
you send in the chat without selecting blocks first. It is kept on your
account, for every workspace you are in, and applies to the messages you
send: someone else in the same chat has their own setting. A selection
always wins over it.

On a workspace's docs and canvases, and on its other pages (files,
monitors and so on):

- **Only what I select** (the default): nothing but your message until you
  select blocks, docs or repositories.
- **The whole workspace**: every block on its canvases and docs that you
  may open, and every repository connected to it. The agent gets the list of
  blocks with where each one's file is, and opens them as it needs them.

In a project:

- **The whole project** (the default): the spec, the linked blocks and the
  project's files.
- **Only the spec and what I select**: the project's spec, and nothing
  else until you select more.

An account that had chosen **Only pinned blocks** before canvas pins went
now has **Only what I select** (in a project, **Only the spec and what I
select**).

The line under the workspace chat's composer says which one applies: for
example "Reads the whole workspace, until you select blocks" on a canvas. See
[chat](chat.md#context).

The setting is not used where the context is fixed by the page: a
[stat's or a prototype's own chat](chat.md#pages-with-their-own-chat), an
[investigation](investigations.md), a message sent together with a monitor
or stats, and the turns that write a spec or carry it out. A project's chat
also reads the whole project until the project is started, and while it
waits for your answer to a question (those always read everything linked
to the project).

## The sidebar {#sidebar}

At the top of the sidebar are **Search** (⌘K), **Home**, **Inbox** and
**Everything**. Under them, **Recents** lists the last five things you
opened in the workspace, and **Projects** the six with the newest activity
(**Show all** lists the rest in place; the heading opens the Projects page).
**Messages** lists your conversations with people, **Docs** the workspace's
docs (its **+** makes a new one; it is there while the Docs mod is on), and
**Unread** what is
new in the docs, tasks and projects you follow. A [mod](../mods/views.md)
can add a section of its own; it goes away when the mod is turned off.

At the foot are **Mods**, **Computers**, **Agents** and **Workspace
settings**, and the **⋯** beside them, **More in workspace**: Calendar,
Plan, Pinned, Actions and Prototypes; Manage repositories, Monitors,
Insights, Apps, Feedback and History; making a new doc or sheet; and
Customize sidebar, People and Settings. A row whose
[By Yard mod](../mods/by-yard.md) is off is left out.

**Customize sidebar** moves sections up or down and hides the ones you do
not want. The order is kept with your account, so it is the same in every
browser and workspace.

## Long pasted text {#pasted-text}

**Account settings → Composer** decides when text you paste into a message
box is attached as a file instead. With **Attach long pasted text as a
file** on, a paste of at least the number of characters you set (10,000
unless you change it; from 1,000 to 100,000) becomes a
`pasted-text-<date>-<time>.txt` attachment, and the box keeps what you had
typed. A paste that would make the message longer than it may be (20,000
characters for a chat message or a new request, 8,000 for a comment, 4,000
for a comment on a prototype) is always attached as a file, even with the
setting off.

This applies in every box that takes files: a chat, the box that starts
work, comments on a canvas, a spec or a prototype, and the Actions page. It is kept on your
account, so it follows you to every browser. See
[chat](chat.md#attachments) for what happens in the box.
