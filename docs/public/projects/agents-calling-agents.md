---
title: Agents calling agents
slug: projects/agents-calling-agents
description: Have an agent hand a task to another of the workspace's agents, in a child chat, and get woken when it is done.
section: How-to
group: Run a project
order: 12
updated: 2026-12-07
covers:
  - docker/box/yard.ts
  - apps/api/src/lib/chat/delegation.ts
  - apps/web/src/lib/settings/AgentsSettingsTab.svelte
---

An agent working in a project can give part of its task to another agent of the workspace. The other agent works in a child chat of its own. When it finishes, the first agent is woken with its answer.

The workspace's agents, their specs and the lead are set up in workspace settings, **Agents**. See [Agents](../features/agents.md#lead).

## See who you can call

In the project's terminal, or from the agent itself:

```sh
yard agent list
```

Each line shows the agent's name (and `(lead)` for the lead), its CLI and model, and the computer it runs on. Under it are its tags, what to give it first, and the first line of its spec.

## Call an agent

The task is a file, or `-` to read it from standard input:

```sh
yard agent call reviewer --task task.md
echo "Check the login page on Windows" | yard agent call tester --task -
```

The agent is found by its id or its name. It must be turned on.

| Option | What it does |
| --- | --- |
| `--computer <name>` | Run the child's builds and commands on another computer: a computer's name, or words its platform and spec must have, such as `windows` or `gpu`. `any` keeps the child on the project's own computer. Without the option, the agent's own **Runs on** applies. |
| `--wait` | Stay until the child is done, and print its last reply. |
| `--timeout <s>` | With `--wait`, how long to wait. The default is 600 seconds. After that the child goes on, and `yard agent call` stops waiting. |
| `--key <key>` | A name for this call. Calling again with the same key gives back the child already started, so a retry does not start a second one. |

The call works only inside a running agent turn. In a terminal you type in yourself, it says to start the work from the chat instead.

> **Note**
> Another computer needs a project, and the computer must be online, up to date and allowed in the workspace. From 0.62.0 the child works there in a live session: its own folder `sessions/<session>` on that computer, with the project's repositories in it, and a card in the calling chat that follows it while it runs and keeps a summary after. See [An agent on another computer](../features/agents.md#remote-sessions). An older computer becomes the project's remote computer instead, and the child runs its commands there with `yard remote run` (see [Work on another computer](another-computer.md)).

## The child chat

The child is titled with the agent's name and the first line of the task. The caller's chat shows "Started a child: …", and the child shows as a child thread of the project's chat. You can open it and read along, or answer it.

Without `--wait`, the call returns at once and says where the child's commands run. The caller goes on with its own work.

When the child's turn ends, the caller gets a message that says whether the child finished, failed, or has a question that a person answers in its chat. The message includes the child's last reply or its question. If the caller is still working, the message reaches it during its turn. If not, it starts a new turn.

To follow or stop children:

```sh
yard crew status
yard crew cancel <child>
```

A stopped child tells the caller "The child … was stopped."

## Limits

Delegation runs on a person's subscription, so it stops at limits. They are in workspace settings, **Agents**, under **Working together**:

| Setting | Default | What it limits |
| --- | --- | --- |
| **Turn limit** | 4 | How many messages agents send each other in a chat before they stop and a person carries it on. |
| **Children at once** | 5 | Children working at the same time. More are refused until one ends. |
| **Levels deep** | 1 | Whether a child may call another agent in turn. With 1, it may not. |

The number of children started since a person last wrote is also capped, at **Children at once** times **Turn limit**. Only workspace owners change these limits.

**Agents can message each other** is a separate switch. It allows `yard chat message agent:<name>`, a message to another agent's chat. `yard agent call` does not depend on it.

## When a call is refused

- You only view the project: a call needs edit access.
- The agent is not found or is turned off.
- No computer fits: the message names the computers that are offline or not allowed here.
- The child would be too deep, or too many children are working.
