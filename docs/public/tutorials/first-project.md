---
title: Your first item
slug: tutorials/first-project
description: Hand a piece of work to a coding agent, from describing it as an item to a merged pull request, with a demo of the road at the end.
section: Tutorials
order: 2
updated: 2026-12-30
covers:
  - apps/web/src/routes/(app)/*/*/items/**
  - apps/web/src/lib/items/item-work.svelte.ts
  - apps/web/src/lib/items/PlanTab.svelte
  - apps/web/src/lib/items/ItemNextStep.svelte
  - apps/web/src/lib/items/pr.svelte.ts
  - apps/web/src/lib/container/done-bar.ts
  - packages/shared/ui/objects/StartWork.svelte
  - packages/shared/ui/container/NextStepBar.svelte
  - apps/web/src/lib/docs/demos/spec-flow.svelte.ts
---

An item is one piece of work in a project. You describe it, an agent plans
it for you to approve, then it works in its own container on your machine
and ends with pull requests you review and merge. This tutorial walks the
whole road once.

You need a project on a machine, an agent account under **Settings**,
**Agent accounts**, and for code changes a repository attached to the project
(see [repositories and git](../features/repositories-and-git.md)).

## 1. Describe the work

Open **Items** (`G T`) in your project. The box above the list says
*Describe the work, and an agent plans it for you to approve*. Write what
should happen; the first line becomes the item's title, the rest goes to the
agent as its brief:

```text
Add bulk select to the asset grid
Shift-click selects a range; a floating bar offers Move to folder and
Delete. Delete can be undone for 8 seconds.
```

Click **Plan it**. An item is made (`AL-12`), its agent starts planning, and
a toast says so. To give the agent more to start from (a screenshot, a file,
a doc), add it in the item's conversation.

You can also make an item with **New item** and start it later: **Start
with Claude** on its row or its page starts the work, and the caret beside it
picks another agent or account, **Plan first**, and the machine it runs on.

## 2. Approve the plan

Open the item. Its **Plan** tab says *The plan waits for you* once the agent
is done planning: the steps it means to take and the **Done criteria**,
grouped as must, should and nice. Read them, then:

- **Approve plan and run** lets the agent build it;
- **Request changes** sends a note (*What should the agent change?*) and the
  agent plans again.

A criterion that does not matter this time can be skipped with a note.

## 3. Work

The agent works through its plan in its own container, in a worktree of each
repository on a branch of its own. The **Conversation** tab shows each step
as it runs, its questions and your replies; the criteria tick off as each one
is verified. **Changes** shows the diff so far, and **Runs** every run of the
agent and its tests.

If the agent is missing something it asks: the step shows **Needs input**,
the question waits in the conversation, and you hear about it in your
[Inbox](../features/inbox.md).

## 4. Push, review, merge

When the work is done the bar under the item's head always names the next
step, and a button that cannot be pressed yet says why:

1. **Push branch** sends the branches to GitHub. They are pushed as you;
   agents never push. (If the agent left changes uncommitted, the bar offers
   **Review changes** first, in the Changes tab.)
2. **Open PRs** opens a pull request for each repository, also as you. If the
   agent left criteria open, the bar offers **Review criteria**, **Continue
   working** or **Accept as is** first; only open must-haves hold up the
   merge.
3. **Merge PRs and finish** once they are approved: it merges, then closes
   the work. **Merge PRs only**, in the menu beside it, merges and leaves it
   open. **Queue for merge** puts it in the project's merge queue instead
   ([Runs › Merge queue](../features/runs.md)). If a pull request conflicts
   with its base, the bar offers **Resolve conflicts**: the agent merges the
   base in and commits, you push, and then it can be merged.
4. Closed work reads *The work is closed*, with its pull requests, and
   **Reopen** brings it back.

Work without a repository, or without commits, ends differently: the bar
offers **Take files into the workspace…** to keep what the agent made in the
project's files, then closes.

Here is the bar on sample data. Choose **Start work**, wait for the plan to
finish, then follow the bar.

```demo spec-flow
```

## Next

- [Items](../features/items.md) in full: the board, cycles and Ready to ship.
- [Example prompts](../examples.md) to start from.
