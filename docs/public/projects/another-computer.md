---
title: Work on another computer
slug: projects/another-computer
description: Run a project's commands on another of your organization's computers, for another OS, a real screen or a GPU, and move a whole workspace to a new computer.
section: How-to
group: Run a project
order: 13
updated: 2026-12-12
covers:
  - docker/box/yard.ts
  - packages/shared/ui/container/NeedsCard.svelte
  - apps/web/src/lib/settings/RunnerTab.svelte
  - apps/web/src/lib/settings/runner.svelte.ts
  - apps/api/src/lib/chat/delegation.ts
  - apps/api/src/lib/chat/remote-sessions.ts
---

A workspace lives on one computer, its home computer. Its files, containers and terminals are there. Some work needs something that computer does not have: another OS, a real screen, a GPU. For that, a project can send commands to another computer and get the results back. The project itself stays where it is.

For what a computer is, see [What a computer is](../computers/what-a-computer-is.md).

> **Note**
> A single project cannot move to another computer yet. Only a whole workspace moves (see [below](#move-a-whole-workspace)). A project sends remote runs instead.

## Allow computers in the workspace

Open workspace settings, **Computers**. **Also allowed** lists the computers agents here may send commands to. Press **Allow a computer**, pick one, and press **Allow**. **Remove** takes one off the list. With none, agents only use the home computer.

## Pick the computer when you start {#runs-on}

**Runs on**, beside who works on it in the start box and the
[workspace chat](../features/chat.md#workspace-chat), offers the workspace's
machine and every computer allowed for all its projects. Pick another one and
the project runs its builds, tests and other commands there: its agent stays
on the workspace machine, edits the files there, and runs commands with
`yard remote run` (below). **Add a machine…** opens the workspace's
**Computers**. Through the API it is `runnerId` when creating a project; a
computer the workspace has not allowed, or one allowed for another project
only, is refused.

## Pick the computer for a project

When an agent finds that a project needs something, it says so with `yard needs set desktop` (for example `--os windows --real-screen`). The project then shows the **Needs a machine** card:

- **Fits** lists the organization's computers that match. Each shows whether it is confirmed, reported, not allowed here yet, or does not match.
- **Use this one** picks an allowed computer for this project.
- **Run probe** takes a screenshot of that computer's screen, to check it.
- **Connect** allows a computer that is not allowed yet and picks it. You choose **Allow it in this workspace, for every project** or **Only for this project**.
- A computer that is too old for remote runs says to update it first.

If the home computer already has what is needed, the card says so, and checks run there. Viewers see the card without its buttons.

## Run commands there

From the project's terminal, or by the agent:

```sh
yard computers
yard remote run -- npm test
yard remote run --timeout 60 -- ./build.ps1
yard remote status
yard remote cancel <run>
```

- `yard computers` (the same as `yard remote runners`) lists the computers the project can use, with their state, whether they are online, their platform and a note. A `*` marks the one picked for this project.
- `yard remote run` sends the project's worktrees as they are now, uncommitted changes included, and runs the command there. It shows the log as it runs and ends with the command's exit code. The timeout is in minutes: 30 by default, 120 at most.
- Files the command writes to `$YARD_OUT` come back to `.yard/remote/<run>/`. Pictures (PNG) also go to `.yard/screenshots/`.

The card's **Remote runs** list shows each run (packing, running, passed, failed, cancelled, could not run), with its log and **Cancel**.

## An agent on another computer {#agent-sessions}

An agent's **Runs on** (workspace settings, **Agents**) names the computer it needs. When another agent calls it with `yard agent call`, Yard picks an allowed, online computer that fits, and the called agent works there in a live session of its own:

- It runs its turns on that computer, in its own folder `sessions/<session>`, with each of the project's repositories copied in as a git repository of its own (branch `yard-session`). The project's own checkout is never touched, and two sessions never share a folder.
- The calling chat shows a card that follows the session while it runs: what the agent says, its last steps and the last lines its commands printed, with **Stop**. When it ends, the card keeps a summary, with **Show details** and **Open its chat**.
- The folder is kept for review after the session ends, and removed once nothing has used it for longer than the computer keeps archives.

This needs that computer on 0.62.0 or later. An older one becomes the project's remote computer instead, and the called agent runs its commands there with `yard remote run`, as above. The details are in [An agent on another computer](../features/agents.md#remote-sessions); how to call one is in [Agents calling agents](agents-calling-agents.md).

## Move a whole workspace {#move-a-whole-workspace}

Under **Home computer**, **Move…** moves the workspace to another computer. Only workspace owners can. Pick the computer and confirm **Move workspace**.

- If the current computer is online, the workspace's files, repositories and project worktrees are copied straight to the new one. Nobody can edit while it runs. The workspace stays where it is until the copy is complete; then its containers restart. If the copy fails, the workspace stays.
- If the current computer is offline, the workspace is restored from its copy in the storage bucket. Changes since the last sync, and commits not pushed, are lost. Without a bucket or a synced copy, it cannot move.

For more on remote runs from the computer's side, see [Connect a computer](../install/runner.md).
