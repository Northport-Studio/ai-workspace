---
title: Make a mod with AI
slug: mods/make-with-ai
description: Ask an agent whether a mod for your tool is worth building, then have it write the mod as a draft you approve.
section: How-to
group: Connect and configure
order: 30
updated: 2026-12-06
covers:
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

You can also ask later, from any chat.

## From any chat

Ask a project's agent for a mod, in your own words. For example: "Make a mod that shows our open Sentry issues in the sidebar." It helps to say:

- which service it talks to, and where its API docs are;
- what you want to see, and where: the sidebar, a project's Mods tab, a doc;
- what agents may do with it, and what must ask a person first.

The agent writes the mod's files in its folder. Then it sends them as a draft:

```sh
yard mod draft sentry ./sentry --summary "A first Sentry mod"
```

`yard mod check sentry ./sentry` runs the same checks first, without making a draft. A draft for a mod that does not exist yet makes a new mod in the workspace.
## Approve it

The new mod shows on the Mods page with a draft. Open it, read what it adds and what access it asks for, and **Approve**, **Refine** or **Reject**. See [Change a mod, approve or reject](drafts.md).

If the mod talks to another service, it then needs its keys. See [Keys, webhooks and setup](setup.md).

## What an agent cannot do

- Approve its own draft. A change to a mod goes live only when a person approves it.
- Run an action that changes data without a person. The action waits, and a person runs it from ⌘K or from a view.

See [Mod reference](reference.md) for every file and field the agent can use.
