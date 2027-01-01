---
title: Work on another computer
slug: projects/another-computer
description: Let a project run commands on another machine of your organization, for another OS, a real screen or a GPU.
section: How-to
group: Run a project
order: 13
updated: 2027-01-01
covers:
  - docker/box/yard.ts
  - apps/api/src/v1/remote-runs.ts
  - apps/api/src/lib/remote-approval.ts
  - apps/web/src/lib/settings/sections/machines/RemoteRunPrompts.svelte
  - apps/web/src/lib/project-new/**
  - apps/api/src/lib/chat/delegation.ts
  - apps/api/src/lib/chat/remote-sessions.ts
---

A project lives on one machine, its home machine. Its files, containers and
terminals are there, and its agents run there. Some work needs something that
machine does not have: another OS, a real screen, a GPU. For that, the
project's agents can send commands to another machine and get the results
back. The project itself stays where it is.

For what a machine is, see [Machines](../computers/machines.md).

## Choose the machines {#runs-on}

In the [New project](templates.md) dialog, **Runs on** picks the home machine.
Under **Access**, tick the other machines the project may send commands to.
See [Access to org resources](grants.md).

Project → **Access** lists the machines that hold the project, with **Home**
marking its home machine. It does not add machines yet. To allow one more
machine later, use the API: `PUT /v1/workspaces/{ws}/runners/{runner}` allows
it, and `DELETE` on the same path stops allowing it. See the [API](../api.md).

With no other machines allowed, agents only use the home machine.

## Run commands there

From the project's terminal, or by the agent:

```sh
yard computers
yard remote run -- npm test
yard remote run --timeout 60 -- ./build.ps1
yard remote status
yard remote cancel <run>
```

- `yard computers` (the same as `yard remote runners`) lists the machines the
  project can use, with their state, whether they are online, their platform
  and a note. A `*` marks the one picked for this project.
- `yard remote run` sends the project's worktrees as they are now, uncommitted
  changes included, and runs the command there. It shows the log as it runs
  and ends with the command's exit code. The timeout is in minutes: 30 by
  default, 120 at most.
- Files the command writes to `$YARD_OUT` come back to `.yard/remote/<run>/`.
  Pictures (PNG) also go to `.yard/screenshots/`.

### Permission first {#permission}

Nothing reaches the other computer until someone says yes. The computer's
owner, and whoever allowed the computer in the workspace, get a prompt in
their Inbox, on **Settings > Machines** and, when that computer runs the
desktop app, in its **Privacy & control** screen. The prompt shows the
computer, the command, the files sent (how many, their size and the list),
what comes back and the time limit. The choices:

- **Run once**: this run only.
- **Always for this project**: runs from this project on this computer start
  without asking.
- **Always on this computer**: runs from any project of this workspace on
  this computer start without asking.
- **Deny**: the run is cancelled.

While it waits, `yard remote run` prints `waiting for permission`. An
unanswered prompt is cancelled after 30 minutes. Each answer is recorded;
the "Always" ones are listed on **Settings > Machines** under *Remote runs
allowed without asking*, where **Take back** ends them. The run's log starts
with who allowed it.

An agent can say what the project needs with `yard needs set desktop` (for
example `--os windows --real-screen`).

## An agent on another computer {#agent-sessions}

An agent's **Runs on** (project settings, **Agents**) names the machine it
needs. When another agent calls it with `yard agent call`, Yard picks an
allowed, online machine that fits, and the called agent works there in a live
session of its own:

- First the machine's owner is asked, with the same prompt and choices as a
  [run](#permission). It shows the agent and its model, the task, the files
  copied there and the time limit (2 hours a turn, or the project's own
  lower limit). Until someone says yes, nothing goes to that machine and the
  card says it is waiting. Deny, or no answer in 30 minutes, and the session
  never starts: the calling agent is told why.
- It runs its turns on that machine, in its own folder `sessions/<session>`,
  with each of the project's repositories copied in as a git repository of its
  own (branch `yard-session`). The project's own checkout is never touched, and
  two sessions never share a folder.
- The calling chat shows a card that follows the session while it runs: what
  the agent says, its last steps and the last lines its commands printed, with
  **Stop**. When it ends, the card keeps a summary, with **Show details** and
  **Open its chat**.
- The folder is kept for review after the session ends, and removed once
  nothing has used it for longer than the machine keeps archives.

This needs that machine on 0.62.0 or later. An older one becomes the project's
remote machine instead, and the called agent runs its commands there with
`yard remote run`, as above. The details are in
[An agent on another computer](../features/agents.md#remote-sessions); how to
call one is in [Agents calling agents](agents-calling-agents.md).

## Move a project to another machine {#move-a-whole-workspace}

The web app has no way to move a project's home machine yet. The API can:
`PATCH /v1/workspaces/{ws}` with a new runner. If the current machine is
online, the files are copied straight across, and the project stays where it
is until the copy is complete. If it is offline, the project is restored from
its copy in the storage bucket, and changes since the last sync are lost.

For more on remote runs from the machine's side, see
[Connect a computer](../install/runner.md).
