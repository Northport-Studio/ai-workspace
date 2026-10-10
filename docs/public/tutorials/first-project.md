---
title: Your first project
slug: tutorials/first-project
description: Hand a piece of work to a coding agent, from selecting what describes it to a merged pull request, with a demo of the whole road.
section: Tutorials
order: 2
updated: 2026-10-10
covers:
  - apps/web/src/lib/container/**
  - packages/shared/ui/container/SpecActionBar.svelte
  - apps/web/src/lib/container/done-bar.ts
  - apps/web/src/lib/docs/demos/spec-flow.svelte.ts
---

A project is a piece of work handed to an agent. It starts from a spec,
runs in its own container on your runner, and ends with pull requests you
review and merge. This tutorial walks the whole road once.

You need a workspace on a runner, an agent account connected under
**Account settings**, **Agents**, and for code changes a repository on the board (see
[repositories and git](../features/repositories-and-git.md)).

## 1. Select what describes the work

On the board, select the blocks the agent should start from: the note
that describes the change, the mockup, the link to the research, the
repository. Pinned blocks always go along; with nothing selected, they are
the only context.

## 2. Write spec

Choose **Write spec** in the selection bar. In the dialog:

- write what the project should do, in a sentence or two (for example
  "Add bulk select to the asset grid using the sketch. Keep Undo.");
- for each repository, choose **new worktree** (the agent may change it)
  or **read-only**;
- pick the agent and model.

Press **Create project** (or `Enter` in the instructions). The project opens with its
agent drafting `spec.md`: a goal and acceptance criteria. Read it and edit
it like any note, together with your team, until it says what you mean.

## 3. Work

Choose **Start work**. The agent plans first, then works through its
plan in its own container, in a worktree of each repository on a
`ctr/<project>` branch. You see each step as it runs, and the criteria tick
off as soon as each one is verified (Yard keeps each tick with the commit it
was verified on). **Stop** halts it at any time.

If the agent is missing something it asks: the project shows **Needs
input** and the questions appear in its chat as a short form.

Here is the whole road on sample data. Choose **Start work**, wait for
the plan to finish, then follow the bar.

```demo spec-flow
```

## 4. Push, review, merge

When the work is done the footer of the Spec section always names the next step,
and a button that cannot be pressed yet says why:

1. **Push branch** sends the branches to GitHub. They are pushed as you;
   agents never push. (If the agent left changes uncommitted, the bar
   offers **Review changes** first, in the project's Git tab.)
2. **Open PRs** opens a pull request for each repository, also as you.
   Review them on GitHub or in the project's Git tab. If the agent left
   criteria open, the project reads **K criteria open** instead of **Done**,
   Yard asks before opening, and the pull requests open as drafts that list
   the open criteria first; they are marked ready once the criteria are
   ticked or you accept the project as it is.
3. **Merge PRs and finish** once they are approved: it merges, then
   closes the project. **Merge PRs only**, in the menu beside it, merges
   and leaves the project open. If a pull request conflicts with its base,
   the bar offers **Resolve conflicts** instead: the agent merges the base
   in and commits, you push, and then it can be merged.
4. **Close project** archives the project with its chat and files. It
   stays under **Closed** in the sidebar and can be reopened. The blocks it
   linked keep a **Done in "<project>"** badge; its menu can archive them.

A project without a repository, or without commits, ends differently: the
bar offers **Take files into the workspace…** to bring what the agent made
onto the board, then **Close project**.

## Next

- [Projects and specs](../features/projects-and-specs.md) in full.
- [Example prompts](../examples.md) to start from.
