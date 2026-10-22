---
title: Goals
slug: features/goals
description: Start from one sentence, choose how much the agent decides on its own, and follow it through decisions, a design and stages you can run, until the goal is met.
section: How-to
group: Run a project
order: 12
updated: 2026-10-22
covers:
  - packages/shared/src/contract/goal.ts
  - apps/api/src/v1/goals.ts
  - apps/api/src/lib/goals/**
  - apps/api/src/lib/chat/prompt.ts
  - packages/shared/src/doc/decisions.ts
  - packages/shared/ui/app/composer/GoalAlwaysAsk.svelte
  - packages/shared/ui/app/composer/GoalAutonomy.svelte
  - packages/shared/ui/app/GoalSteps.svelte
  - packages/shared/ui/app/PlanChangeCard.svelte
  - packages/shared/ui/canvas/GoalBlock.svelte
  - packages/shared/ui/canvas/DecisionsBlock.svelte
  - packages/shared/src/protocol/box-cli.ts
  - apps/web/src/lib/goals/**
  - apps/web/src/lib/state/goals.svelte.ts
  - apps/web/src/routes/(app)/*/w/*/g/**
  - apps/web/src/lib/workspace/goal-docs.ts
  - docker/box/yard.ts
---

A **goal** is something bigger than one task, set in one sentence: "Build my
own Discord for my gaming group". An agent carries it to the end. It asks you
what it needs to know, writes every answer into a decision document, designs
before it builds, then builds in **stages**: each one an ordinary project that
ends on a checkpoint you can run. You can pause it, steer it and follow it at
any time, and its agent time and cost are always on its page.

## Set a goal

Press **Start work**, pick **Goal** among the modes and write the sentence.
Its context is the composer's chips, as for any work: add the repository it
should build in (with its branch), and the docs or canvases that say what
you want. With no repository given, the goal's agent asks for one once the
stack is decided, or offers to start a monorepo.

Two settings come with the sentence:

- **Ask me before deciding** or **Autopilot**, at the right of the modes. On
  "Ask me" every open decision waits for you. On Autopilot the agent decides
  with the option it would recommend and writes it down as *assumed*, so you
  can see and change it.
- **Always asks, also on autopilot**: app and domain changes, new secrets,
  deleting data, spending over an amount a month, and anything you add.
  **Merging a stage into the base branch** is offered there too, off by
  default: add it to merge every stage yourself, also on Autopilot.

**Set the goal** opens the goal's page. The goal is listed under **Goals** in
the sidebar, with what it waits for: *Needs you*, *Working*, *Paused* or
*Goal met*. Hover the row for a preview: the goal's sentence (or the
question it waits on), where it is, its stage and criteria, health and agent
time. Its **⋯** menu has **Copy link**, **Rename**, **Pause** or **Resume**,
**Close goal** and **Delete…**. It also gets a **goal block** on the workspace's **Main** canvas,
so the canvas shows the goal itself and not only its doc, goal.md. goal.md is
on the goal's page (the **Decisions** tab) and not listed under **Docs**: not
in the sidebar, on the Docs page or among the docs you pick as context.

## Iterations: how a goal keeps going

A goal does not stop after its agent's turn. Yard's **goal driver** looks at
every open goal whenever something changes, and at least once a minute, and
takes the next step. Each step is an **iteration**, with why it started and
how it ended:

- **Its agent is woken** with the reason: carry on (decide or ask what is
  open, move to the design, write the plan), the design was kept, a stage was
  merged, a stage's project stopped with criteria open, app changes were
  applied or rejected, the goal was resumed, or every stage is done and the
  goal is checked one last time. The chat shows one line for it,
  "Goal driver · iteration 7: Stage 1 (Foundation) was merged".
- **The next stage starts** on Autopilot once the one before it is merged
  (and the design, if there is one, is kept). On Ask me the agent asks first.
- **A finished stage is merged.** When its project is done with every
  criterion ticked, Autopilot puts it in the workspace's merge queue, which
  pushes it, opens its pull requests and merges them. On Ask me, or with
  **Merging a stage** among what it always asks, the stage shows **Ready to
  merge** with **Merge** instead.
- **A merged stage is checkpointed**: tagged `stage-<n>` and marked done,
  whether or not anyone has the goal open.
- **The goal is met** when every stage is done and the agent's last check of
  their criteria holds.

What you write in the chat starts an iteration of its own (*You answered*, or
*A note from the chat*). The goal waits instead of going on when there is a
question for you, app changes to approve, a design to review, a stage to
merge, or a stage's agent asking something; the next bar, the sidebar and the
goal block all say which.

An iteration that changes nothing in goal.md, the plan, the phase or the
stages counts as a stall. After three in a row the goal stops, the chat says
why, and the next bar shows **Stuck after 3 tries** with **Try again**. When
the goal's agents cost more this month than the spend it always asks about,
it pauses and says so; **Resume** goes on.

## The goal's page

The page has the goal's head (Ask me or Autopilot, **Pause** or **Resume**,
the iteration it is at, who set it, its repository, and its agent time and
cost), a strip of five
steps (Goal, Decisions, Design, Build in stages, Goal met), a bar with what
moves it on now, and its tabs:

- **Overview**: the goal, whether it is met (its criteria and the last
  check), what waits for you, its last iterations, what the agent decided on
  its own (each with **Change**), and its stages.
- **Decisions**: goal.md, the goal's decision document. It is a doc of the
  workspace kept with its goal, so doc lists leave it out: headings, text and **Decisions** blocks, edited like any
  other doc. A readiness bar on top says how much is decided. **Decide all
  for me** has the agent decide every open row itself.
- **Design**: what the agent researched, the rules it designs by (against
  generic AI looks, and for accessibility), its draft design system, and
  preview screens you comment on and refine like a prototype. While a design
  round waits for review, no stage starts: **Keep this design** freezes it, and
  the stages build from it.
- **Stages**: how far the goal is, the agent's written update, and a card
  per stage. A done stage is tagged `stage-<n>` on the commit it merged as:
  **Run this stage** opens a project on that checkpoint, **Feedback** goes to
  the agent, and **Roll back…** plans again from there (nothing on `main` is
  rewritten). The stage being built is a project under **Work**.
- **Apps**: the apps of the goal's repositories (never their secret values)
  and the app changes its agents propose, as a diff to apply or reject. A
  secret that needs a value is flagged.
- **Activity**: what happened, newest first, every iteration among it.

The chat beside the page is the **goal agent**. It asks one question at a
time, with the option it recommends selected and its reason, links worth
reading, and **Decide for me**. Write what you think at any time: a note that
stays inside the goal and its limits changes the plan at once, shown as a
**Plan change** with **Undo**. Ask for a section ("Add a section for
moderation") and it is added to goal.md, marked as added by the agent, with
**Undo**.

## The Decisions block

Type `/` in any doc and pick **Decisions**: a table of key, value, state and
why, one row each. The state is one of **You** (you decided), **Recommended**
(you took the agent's advice), **Assumed** (the agent decided on its own),
**Open** (still to decide) and **Limit** (a line the agent never crosses).
In the doc's file it is a fenced block:

````markdown
```decisions
Users, year one | Under 1,000, 50 at once | you |
Messages | About 20,000 a day | assumed | From 40 active people
Kubernetes | No, not below 10k concurrent | limit | Cost limit
```
````

A table written the usual Markdown way works too: outer bars
(`| a | b | you | why |`), a `Key | Value | State | Why` header and a `---`
row are read, the state in any case, and the why can be left out. Yard writes
it back in the form above.

Limits are yours. If the goal agent changes or removes one in goal.md, Yard puts
it back when the agent's turn ends and says so in the goal's chat, on Ask me and
on Autopilot alike. To move a Limit, change it in goal.md yourself.

## Pause and resume

**Pause** stops the stage being built after the step it is on (a step ends
with a commit, so its branch builds and runs as it is). Its apps and preview
keep running, and the goal's agent still answers in the chat; what you write
goes into the plan when you resume. A paused goal starts no iteration.
**Resume** carries the stage on at the next step, and wakes the goal's agent.

## Close or delete a goal

**Close goal** (in the row's **⋯** menu, in the **⋯** menu on the goal's
own page, or for several goals from the sidebar's selection bar) asks first,
then pauses it and takes it off the sidebar; its projects and goal.md stay.
**Delete…** (in the same menus) asks first, then deletes it for everyone: the
goal, goal.md, its block on the Main canvas, its chat and the goal's own
files (its plan and design under `goals/` in the workspace). The projects of its
stages stay, as ordinary projects. Deleting needs the workspace's runner to be
connected. From the goal's page, both take you back to the workspace.

## On a canvas

**Add**, then **Goal**, on a canvas sets a goal with that canvas as its
context, and puts the goal on that canvas as a block (instead of on Main): its status, criteria and
stages, the question it waits on, **Pause**, **Preview** and **Open the
goal**. An agent places one with `yard-canvas goal <id>`.
