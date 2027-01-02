---
title: Account preferences
slug: features/account-preferences
description: How Settings is laid out, the steps a new account is shown once, and your own settings for how Yard looks, what the agent reads when nothing is selected, when pasted text becomes a file, and the rail.
section: How-to
group: Connect and configure
order: 25
updated: 2027-01-02
covers:
  - apps/web/src/routes/(app)/onboarding/**
  - apps/web/src/lib/onboarding/**
  - apps/web/src/lib/settings/registry.ts
  - apps/web/src/lib/settings/sections/appearance/**
  - apps/web/src/lib/settings/sections/my-features/**
  - apps/web/src/lib/settings/sections/agent-context/**
  - apps/web/src/lib/settings/sections/composer/**
  - apps/web/src/lib/state/appearance.svelte.ts
  - packages/shared/src/contract/appearance.ts
  - apps/web/src/lib/format/default-context.ts
  - apps/api/src/lib/chat/context.ts
  - packages/shared/src/paste-as-file.ts
  - apps/web/src/lib/shell/Rail.svelte
  - apps/web/src/lib/shell/frame.svelte.ts
---

Open **Account** or **Settings** at the foot of the rail, or go to
`/<org>/settings/<section>`. The list of sections takes the place of the
sidebar, in three groups:

- **You**: your account, how Yard looks, agent context, the composer,
  security and notifications.
- **Tools**: what both you and the org have settings for (Agents,
  Integrations, GitHub, API keys, Features, Mods). Each is one page with two
  parts, **For you** and **For everyone in** your org. Members who are not
  admins see the org's part read-only; the org's API keys are shown to admins
  only.
- **Org**: the organization's name, members, repos, machines, secrets,
  storage, usage and billing.

A project's settings are its own list, opened from the project.

**Find a setting** at the top searches every section by name and by the
settings inside it, the project's too. Press `/` to go to it.

## The first steps of a new account {#first-steps}

After you sign up and confirm your email address, Yard shows three steps
before the app. They come up once per account, in whatever browser you
finish them.

1. **Choose how Yard looks**: the theme, the text size and the font.
2. **Choose what the agent reads when nothing is selected**: on a workspace
   board, and in a project.
3. **Your first project**: **Start a new organization** (connect a computer,
   sign in to an AI and give an agent its first project; each step can be
   skipped), or **Join where I was going** when an invite or link brought
   you here (**Look around first** otherwise).

**Continue** and **Back** move between the steps. **Finish setup** saves the
second step and goes on to where the third step points. **Skip setup**, on
any step, opens the app without saving the second step: the agent then reads
what is marked "the default" below. A theme, text size or font you chose on
the first step stays, because it applies as you choose it.

Accounts that existed before these steps were added are not shown them.
Everything in them can be changed later in **Settings**.

## How Yard looks {#appearance}

**Settings**, **Appearance**. These choices are kept on your account, so they
are the same on every device and browser you sign in on.

- **Theme**: **System** (the default) follows the light or dark setting of
  your device, **Light** is dark text on light surfaces, **Dark** is light
  text on dark grey surfaces.
- **Text size**: **Compact** (the default) is 13px text and 28px rows, the
  most on screen; **Comfortable** is 14px text and 30px rows. Someone who
  used Yard before this choice came starts on **Comfortable**. Your
  browser's zoom works as well.
- **Font**: **Geist**, Yard's interface font (the default), **Atkinson
  Hyperlegible**, with letters that are hard to mistake for each other, or
  **OpenDyslexic**, whose heavier letter bottoms keep letters from turning.
  Code stays in the mono font.
- **Reduce motion**: no transitions or animations, whatever your system
  says.

## Features you hide for yourself {#hide-for-me}

**Settings**, **Features**, under **For you**. **Hide for me** lists this
org's features (insights, feedback, preview, research and photos) with a
switch each. Turning one on hides that feature from you alone, in this
org: nobody else's view changes and nothing it holds is removed. A feature
the org or project has switched off for everyone shows as already off, and
its switch cannot be used; an admin turns it back on further down the same page.

## What the agent reads when nothing is selected {#default-context}

**Settings**, **Agent context**. This is the context of a request you send
in the chat without selecting blocks first. It is kept on your account, for
every project you are in, and applies to the messages you send: someone else
in the same chat has their own setting. A selection always wins over it.

**On a project's pages** (its docs, files and the others):

- **Only what I select** (the default): nothing but your message until you
  select blocks, docs or repos.
- **The whole workspace**: every doc, every block that you
  may open, and every repo connected to it. The agent gets the list of
  blocks with where each one's file is, and opens them as it needs them.

**In a project** (a project's spec and its work):

- **The whole project** (the default): the spec, the linked blocks and the
  project's files.
- **Only the spec and what I select**: the project's spec, and nothing
  else until you select more.

The line under the chat's composer says which one applies: for example
"Reads the whole workspace, until you select blocks". See
[what the AI gets](../context/what-the-ai-gets.md#when-nothing-is-selected).

The setting is not used where the context is fixed by the page: a
[page's own chat](chat.md#pages-with-their-own-chat), an
[investigation](investigations.md), and the turns that write a spec or carry
it out. A project's chat also reads the whole project until the project is
started, and while it waits for your answer to a question (those always read
everything linked to the project).

## The rail {#rail}

The rail down the left lists Yard's apps, then the apps mods add, and at its
foot **Settings** and **Account**. Right-click an app and choose **Hide**
followed by its name (**Hide Files from the rail**, say) to take it away; the same menu lists the **Hidden
apps**, and choosing one brings it back. Home cannot be hidden. What you hide
is kept with your account, so it is the same in every browser.

## Long pasted text {#pasted-text}

**Settings**, **Composer** decides when text you paste into a message box is
attached as a file instead. With **Attach long pasted text as a file** on, a
paste of at least the number of characters you set under **From how many
characters** (10,000 unless you change it; from 1,000 to 100,000) becomes a
`pasted-text-<date>-<time>.txt` attachment, and the box keeps what you had
typed. A paste that would make the message longer than it may be (20,000
characters for a chat message or a new request, 8,000 for a comment, 4,000
for a comment on a prototype) is always attached as a file, even with the
setting off.

This applies in every box that takes files: a chat, the box that starts
work, and comments. It is kept on your account, so it follows you to every
browser. See [chat](chat.md#attachments) for what happens in the box.
