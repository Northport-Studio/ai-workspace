---
title: Make a mod with AI
slug: mods/make-with-ai
description: Ask an agent whether a mod for your tool is worth building, then have it write the mod as a draft you approve.
section: How-to
group: Connect and configure
order: 30
updated: 2026-12-09
covers:
  - apps/web/src/lib/mods/AskModAi.svelte
  - apps/web/src/lib/mods/make-mod-dialog.svelte.ts
  - apps/web/src/lib/onboarding/tools.ts
  - apps/web/src/lib/state/setup.svelte.ts
  - apps/api/src/lib/chat/prompt.ts
  - apps/api/src/lib/mods/drafts.ts
  - docker/box/yard.ts
---

# Make a mod with AI

An agent can write a mod for you. What it writes arrives as a draft, and a person approves it.

You need a computer and an AI set up first. The agent works on the computer.

## When you set up the workspace

In the **Your tools** step, pick the tools your team uses. For a tool Yard has no mod for, pick it anyway, or add it with **+ Other…**.

After the computer and the AI are ready, the **Custom tools** step lists those tools. For each one:

1. Press **Ask an agent**. Yard starts a small project, **Check** and the tool's name.
2. The agent reads the tool's API docs. It answers in a few lines:
   - what the mod would do here: what it shows, what it keeps up to date, what agents could do with it;
   - which keys it needs, and who would set them;
   - what would make it hard, such as sign-in only through OAuth, no webhooks, or rate limits.
3. Press **Open its chat** to read the answer.
4. Say yes in that chat if you want the mod. The agent writes nothing before that.

You can also ask later, from the Mods page or from any chat.

## From the Mods page

The Mods page has a box, **Make a mod with AI**. Say what you want, then pick where the agent works:

- **In the mod editor**: Yard makes the mod and opens its editor, with the agent's chat beside the files.
- **As a project**: Yard makes the mod and starts a project for it, **Mod: ** and its id. Pick this for bigger work, such as a mod for a service with an API to read.

Either way, you give the mod a name and say who it is for, and the agent sends its work as drafts.

To change a mod that is already there, open it on the Mods page. Its box, **Change** and its name **with AI**, takes the same two choices. For a mod that came with Yard, the change becomes this workspace's own copy of it.

**Copy as a new mod** makes a copy with an id and a name of its own. You can say what should change; the copy is a new mod, not a page of Yard, even when the original was one.

## From any chat

Ask a project's agent for a mod, in your own words. For example: "Make a mod that shows our open Sentry issues in the sidebar." It helps to say:

- which service it talks to, and where its API docs are;
- what you want to see, and where: the sidebar, a tab on a project, a doc, a chat;
- what agents may do with it, and what must ask a person first.

The agent writes the mod's files in its folder. Then it sends them as a draft:

```sh
yard mod draft sentry ./sentry --summary "A first Sentry mod"
```

`yard mod check sentry ./sentry` runs the same checks first, without making a draft. A draft for a mod that does not exist yet makes a new mod in the workspace.

A mod that only one project needs can live in that project's repository instead, at `.yard/mods/<id>/`. Ask the agent to put it there; it is a commit, not a draft, and it is on in that project only. See [Config files in .yard/mods](config-files.md#project-mods) and the [Pulse example](examples/pulse.md).

## Start from a view in a chat

You can also start smaller. Ask the agent in a chat to show something ("this week's signups as stat boxes and a chart"). It draws a view in its reply. **Save to mod** under the view turns it into a draft of a new mod or one of the workspace's own. See [Views in a chat](views.md#chat).
## Approve it

The new mod shows on the Mods page with a draft. Open it, read what it adds and what access it asks for, and **Approve**, **Refine** or **Reject**. See [Change a mod, approve or reject](drafts.md).

If the mod talks to another service, it then needs its keys. See [Keys, webhooks and setup](setup.md).

## What an agent cannot do

- Approve its own draft. A change to a mod goes live only when a person approves it.
- Run an action that changes data without a person. The action waits, and a person runs it from ⌘K or from a view.

See [Mod reference](reference.md) for every file and field the agent can use.
