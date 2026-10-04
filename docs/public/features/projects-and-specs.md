---
title: Projects and specs
slug: features/projects-and-specs
description: Turn a selection on the canvas into a spec, let an agent build it in its own container, and finish with pull requests.
section: Features
order: 6
updated: 2026-10-04
covers:
  - apps/web/src/lib/container/**
  - apps/web/src/lib/workspace/ContainersSidebar.svelte
  - apps/web/src/routes/(app)/*/w/*/c/**
  - packages/shared/ui/container/**
  - apps/api/src/v1/containers.ts
  - apps/api/src/lib/containers.ts
---

A **project** is one piece of work handed to an agent. It starts from a
spec, runs in a container of its own, and ends with pull requests. Projects
are listed in the left sidebar under **Projects**.

## Create a spec

Select the blocks that describe the task on the canvas and choose
**Create spec →** in the selection bar. With nothing selected, the whole
canvas is used. You can also start one from **+ New** beside Projects in the
sidebar.

The **Create spec** dialog has:

- an instructions field for what the project should do, where you can
  attach files, point at blocks, type `@` to attach a workspace file, use
  `/attach` and `/model`, and dictate with the microphone button;
- the blocks it starts from, as chips you can remove, plus any
  [pinned blocks](chat.md#context), which are always included;
- a **Repositories** list: for each repository, choose **new worktree** (the
  agent may change it) or **read-only** (it may only read it). Repositories
  that a selected repo or code block points at come first, marked **from
  context**: they are always checked out, as a worktree unless you switch
  them to read-only;
- the agent and model to use.

Choose **Create project**. You need a connected agent; see
[agents](agents.md).

## Start without a spec

When the task is clear and you just want it done, choose
**Work →** in the selection bar instead. It opens the same dialog
set to **Start right away** (the switch under the instructions changes it
either way; the button then reads **Work**). The project is set up
the same way, shows **Setting up** meanwhile, and the agent starts working
in the worktrees as soon as it is ready, from your instructions and the
blocks you picked. There is no spec to review; the spec pane shows the
instructions instead, and you can still write a spec there to steer it.
Questions, **Stop** and **Done** work as for any project.

## What a project is

Each project gets its own directory, its own container on the runner and,
for every repository you chose as a worktree, a worktree on the branch
`ctr/<slug>`; read-only ones are checked out without a branch. A repository
the context points at is always checked out, read-only if nobody chose it. On
the project's canvas a repo block says how that project has it. The
blocks you selected are copied onto the project's own canvas and stay on
the workspace canvas as well.

The project page has the tabs **Canvas + spec**, **Files** and **Git**, and
a **Terminal** button ([terminals](terminals.md)).

## The spec draft

First the agent reads the context and the repositories and writes
`spec.md`. Then the project is a **Draft**: everyone with edit access can
change the spec together in real time, and you can ask the project agent in
the [chat](chat.md) to refine it. In a draft the agent does not touch code.

The bar under the spec offers **Discard** (deletes the project) and
**Work →**.

## The project canvas

Blocks on a project's canvas are copies. Editing one marks it `LOCAL EDIT`
and shows a bar, "N block(s) edited only in this project", with **Discard**
and **Sync to workspace** to write the changes back. A block made inside the
project can be copied out with **Take into workspace**, in its action bar.

To add more context later, use **Link to project** on a workspace block, or
drag the block onto the project's row in the sidebar. Linked blocks carry an
`IN N PROJECTS` badge that lists the projects and offers **Unlink from …**.

## Work

**Work →** hands the spec to the agent. While it works:

- the **Agent plan** card shows its task list, step by step;
- a progress bar counts the acceptance criteria ticked in `spec.md`;
- the sidebar row shows how far it is and what it is doing.

Commits are made as the person who pressed Start. **Stop** halts the agent
and returns the project to draft. If the agent stops before finishing, choose
**Back to draft**, **Mark done** or **Resume →**.

## When the agent needs input

When the agent cannot go on without a decision, it asks in the chat. The
bar says **Needs your input**, the sidebar row turns amber and the person
who started the work is notified. Answer the questions in the chat and the
agent carries on.

## Done: push, pull requests, merge

When the work is done, the bar under the spec always names the next step:

1. **Push changes** sends the branches to GitHub.
2. **Open PRs →** opens a pull request per repository.
3. **Merge PRs** merges them once they are approved.
4. **Close project** archives it.

These act with the GitHub account of the person who presses them
(**Account → GitHub**). A button that cannot be used yet says why. With no
repository or nothing committed, the bar offers **Take files into the
workspace…** instead; uncommitted changes lead to **Review and commit →**.

A pull request opened from Yard says which project it comes from, carries
the agent's own summary of the change, the commits and the spec, and, when
a project changes several repositories, lists the project's other pull
requests under **Related pull requests** so a reviewer finds the rest of
the change.

From a finished project you can also choose **Continue working** or
**Start a new project…**, which opens Create spec with the same blocks.

The workspace setting **Delete project worktrees when done** removes
worktrees once the pull requests are merged, never unpushed work.

## Automation

A workspace owner can let Yard take these steps by itself, under
**Settings → General → Automation**. All three are off at first.

- **Approve specs automatically.** When the agent has written a project's
  spec and has no questions, work starts at once, as if the project's author
  had pressed **Work**. A spec that ended with a question or an error waits
  as usual.
- **Push automatically.** Each time the agent finishes a turn in a project
  that is being worked on, its branches are pushed. Code changes are always
  committed first: anything the agent left uncommitted is committed as it
  is, in the name of the person whose turn it was.
- **Open pull requests automatically.** After the push, every repository
  that has no pull request yet gets one. This needs **Push automatically**,
  so turning it on turns that on too.

Each step runs as the person whose agent turn just ended, with their GitHub
account, and the chat says what was done. Nothing is pushed while the agent
is waiting for an answer, after an error or a stop, or when that person has
no GitHub connection (the chat says so). Merging stays with people.

## Close, reopen or delete

**Close project** is the normal end. The project leaves the sidebar and its
worktrees are removed, but nothing is deleted: it is listed under
**Closed** in the sidebar and **Reopen project** brings it back. Closing
warns you when the agent is still working or when work is not on GitHub yet.

**Delete project…** (in the project's menu) removes it for good, and asks
again before losing unpushed work. A closed project can be removed with
**Delete forever…**. Files of deleted projects stay in storage for the
organization's [retention period](storage.md#retention).

## Chat log on the canvas

To keep the conversation with the work, choose **Add chat log to canvas**
in the chat's header, the project's menu or its sidebar row. It becomes a
block on the workspace canvas and stays there even if the project is
deleted. After that, the same item reads **Show chat log on canvas**.
