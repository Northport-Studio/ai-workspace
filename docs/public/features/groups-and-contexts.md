---
title: Context
slug: features/groups-and-contexts
description: What an agent sees as context, on a project's pages and on an item.
section: How-to
group: Plan in docs
order: 10
updated: 2027-01-02
covers:
  - packages/shared/src/entity/resolve.ts
  - apps/web/src/lib/items/**
---

## An item's own context

Each item keeps what it was given under **More**, **Context** on its page.
Blocks you link to an item appear there, and blocks made there can be taken
back into the project with **Take into workspace**. See [items](items.md).

## What an agent sees as context

Agents work from context: what you point them at.

- **Your selection.** What you select in a doc or a prototype, or attach in
  the composer, shows as chips over your message. See
  [start from a selection](start-from-a-selection.md).
- **Nothing selected.** On a project's pages the chat gets your
  message alone, and work you start goes from its instructions alone. On an
  item, everything linked to it is the context. For the chat, you can choose
  the other for your account: the whole project on its pages, or
  only the plan on an item
  ([account preferences](account-preferences.md#default-context)).
- An archived block is never context, even when it is selected.

See [chat](chat.md) for how context shows in a conversation,
[what the AI gets](../context/what-the-ai-gets.md), and
[pointing agents](../tutorials/pointing-agents.md) for a walkthrough.

## Not available yet

Contexts shared across an entire organization, such as a "Branding" set every
project can use, are planned but not built yet.
