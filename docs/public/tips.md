---
title: Tips
slug: tips
description: Get better results from Yard's agents and keep your apps easy to work with: pointing at context, the design system, clear done criteria and more.
section: How-to
group: Examples and tips
order: 2
updated: 2026-12-30
covers:
  - apps/web/src/lib/canvas/canvas.svelte.ts
  - apps/web/src/lib/container/**
  - apps/web/src/lib/items/PlanTab.svelte
  - apps/web/src/lib/items/plan.svelte.ts
  - apps/web/src/lib/items/ProgressSteps.svelte
  - packages/shared/src/criteria.ts
  - packages/shared/src/progress.ts
  - apps/web/src/lib/chat-web/AgentDm.svelte
  - apps/web/src/lib/shell/Rail.svelte
  - apps/web/src/lib/shell/Pinned.svelte
---

## Give the agent the design system

An agent builds UI the way you show it. Keep the design system in a
doc: a note listing the components and when to use them,
a screenshot of the colour and spacing tokens, and a link to the live
component catalogue (Yard's own is at `/design-system`). Link the doc
when you start UI work, and say "use the components in the design system
doc" in the prompt.

## Point at the exact thing

The less the agent has to guess, the better the result:

- **What you are looking at**: **Ask** (`⌘J`) takes the open item, file,
  run or thread as **Looking at** chips; drop the ones the question is not
  about.
- **A file or an object**: link it with **Attach** (**From Files**, **Link
  object**) or type `#` and its name.
- **Some lines**: highlight them in a repository block's explorer and add a
  note saying what is wrong with them.
- **A person or another agent**: type `@`.

See [Pointing an agent at things](tutorials/pointing-agents.md).

## Keep what is always true at hand

Nothing goes with a message unless you link it. Pin what you reach for
every time (the product brief, conventions, the design system) with
**Pin** in its menu; your pins show under **Pinned** in the sidebar, and
**All pinned** opens the Pinned page. A pin does not go with a message by
itself: link it with `#` when you need it.

## Watch the context size

In a chat with an agent, the meter by the message box shows how much of
the model's context the conversation uses, in %, and turns amber from
80 %. When it fills, type `/compact`: the agent summarises the
conversation and you carry on in a fresh chat that starts from the
summary.

## Keep the rail to the apps you use

Right-click an app in the rail and choose **Hide … from the rail** to put
it away; the hidden apps are listed in the same menu, under **Hidden
apps**, to bring back. Mods can add their own apps to the rail.

## Frame by piece of work

Gather everything about one feature (the note, mockups, research links)
into a [frame](features/groups-and-contexts.md) on a canvas. Selecting the
frame selects all of it, it moves as one, and the canvas stays readable as
it grows. `⌘/Ctrl+G` frames the selection.

## Keep done criteria short and checkable

A good plan has a goal in a sentence or two and done criteria that can
each be checked: "Delete can be undone for 8 seconds", not "Deleting
should feel safe". The item's **Plan** tab shows the **Done criteria** by
priority, **Must**, **Should** and **Nice to have**, and the agent ticks
them off as it meets them, so you see progress against what you asked
for. When you ask for changes to a plan, say which criteria matter: mark a
line `(must)`, `(should)` or `(nice)` (see [areas, priorities and
tags](features/projects-and-specs.md#criteria-marks)).

The agent keeps its own steps in `.yard/progress.md`, grouped into
`## Phase N: <title>` sections for bigger work; the **Steps** on the
**Plan** tab follow that file.

## Ask, or make an item?

- **Ask** (`⌘J`) or a chat to explain or summarise something, without
  changing anything.
- Make an item with **Plan it**, or **Start with** an agent on an item,
  for anything else: the agent works in its own branch and ends in pull
  requests or files.

## Answer questions quickly

When an agent is missing context it stops and asks: its step shows
**Needs input** and the question lands in your
[Inbox](features/inbox.md). Answering lets it carry on.

## Let history be your undo

Everything in docs, on canvases and in notes is saved with history.
Rearrange freely: you can see who changed what and revert from
[history](features/history.md).
