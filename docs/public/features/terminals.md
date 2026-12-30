---
title: Terminals
slug: features/terminals
description: Open a shell in a project's container from the Code app, several at once, from your own terminal with the CLI, and straight to a machine's own address.
section: How-to
group: Run a project
order: 9
updated: 2026-12-30
covers:
  - apps/web/src/lib/terminal/**
  - apps/web/src/lib/shell/bottom/**
  - packages/shared/ui/container/TerminalFrame.svelte
  - apps/api/src/ws/terminal.ts
  - apps/runner/src/direct/**
  - apps/runner/src/cli/direct.ts
  - apps/api/src/v1/runners/routes.ts
---

Every project has a terminal: a shell inside the same container its agents
use, on the project's machine. Nothing runs on the device you browse from or
on Yard's servers.

## Open a terminal

There are two places to open one.

- An [item](items.md) that has its own box has a **Terminals** tab: what the
  box uses (CPU, memory) on top, then the item's terminals as tabs.
- The [Code app](code.md)'s bottom panel.

The Code app's bottom panel has
**Problems**, **Terminal** and **Git**; press `` Ctrl+` `` or the terminal
button in the editor's head to open it. The terminal's title says where it
runs, for example `studio-mac ~/launch/app (launch)`: the machine, the
project, the repository and its branch. It follows the worktree on screen.

The shell's own bottom panel (also `` Ctrl+` ``) has a **Terminal** tab too.
Outside the Code app it says "No terminal here" and points you to a
project. On a phone the Code app has no terminal.

## More than one terminal

**New terminal** (the **+** next to the shells) opens another shell in the
same place, with a tab of its own. The **×** on a tab closes that terminal
and ends its shell.

Asking for a terminal gives you one of your own. Others who can edit the
project see your terminals and can open them to watch, but only you can type
in one you opened, and it never gets their GitHub access.

Your shell runs as a user of your own in the container, with a home of your
own: `~` holds your dotfiles and shell history. Files of the project are
shared with everyone who works in it, but another person's shell or agent
cannot read your shell's environment, your agent's sign-in or what your
`yard` command sends. Code the project runs (a git hook, a package script)
runs as whoever runs it, so only work in projects with people you trust with
that.

## Who can use it

People who can edit the project can open terminals; viewers cannot (see
[sharing and roles](sharing-and-roles.md)). If the person who opened a
terminal can no longer edit the project, the terminal ends.

A project on someone's own computer may ask its owner first: a terminal
opened by anyone else then waits until the owner allows it on that computer,
and fails with "Waiting for the owner of this computer to approve" when they
do not answer within 5 minutes. A paused computer opens no terminals. See
[Yard for desktop](../install/desktop.md).

When the machine goes offline the terminal says "Computer offline. The
terminal comes back when it reconnects." A dropped connection is retried by
itself; if the shell exits, choose **Reconnect** to start a new one.

## Copy and paste

| Keys | What they do |
| --- | --- |
| `Ctrl+Shift+C` | Copy the selection. |
| `Ctrl+C` or `⌘C` | Copy the selection; with nothing selected, interrupt the running command. |
| `Ctrl+V`, `Ctrl+Shift+V` or `⌘V` | Paste. |

A right-click opens a menu with **Copy**, **Paste**, **Select all** and
**Clear**. In a terminal, `Ctrl+K` and the other palette keys stay the
shell's.

## Tools in a project terminal

A project terminal has `yard`, `yard-canvas`, `yard-shot` and `yard-display`
on its `PATH`. It can read the project's repositories on GitHub with the
Yard GitHub App's access, the same an agent gets: `git fetch origin` and
`gh pr view` work, and nothing in it can push. Your own GitHub connection
never enters the container. To push, run `yard git push` (Yard pushes the
project's branches as you) or use the Code app's **Git** tab. See
[repositories and git](repositories-and-git.md).

## From your own computer

The `yard` command-line tool opens the same shell in a local terminal with
`yard workspace shell <project>`. See [installing the CLI](../install/cli.md)
and the [CLI reference](../reference/cli.md).

## Direct machine addresses {#direct-runner-domains}

Normally a terminal's traffic passes through Yard's API on its way to the
machine. An organization admin can give a machine an address of its own, so
browsers connect to it directly:

1. On the machine, run `yard runner direct set --listen <host:port>`
   (with `--cert` and `--key`, or behind your own HTTPS proxy).
2. Tell Yard the machine's https address. **Settings**, **Machines** has no
   field for it yet: an organization admin sets it through
   [the API](../api.md), with `PUT /v1/orgs/{org}/runners/{id}/direct` and
   `{"url": "https://…"}`. Yard checks it at once.

File downloads use the same address. When it cannot be reached, the
terminal falls back to the usual route through the API by itself, so nothing
breaks for people outside your network. See
[machines](../computers/machines.md).
