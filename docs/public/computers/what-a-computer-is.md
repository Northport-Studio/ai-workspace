---
title: What a computer is
slug: computers/what-a-computer-is
description: The machines your projects and agents run on, whose each one is, and who may change it.
section: How-to
group: Connect and configure
order: 1
updated: 2026-12-30
covers:
  - apps/api/src/v1/machines.ts
  - packages/shared/src/contract/machines.ts
  - apps/web/src/lib/settings/sections/machines/machines.svelte.ts
  - apps/web/src/lib/computers/computers.ts
---

A computer, or machine, is where Yard runs work. Each project lives on one
machine, its home machine: its files, containers and terminals are there, and
its agents run there. Other machines can keep copies of the project, or run
commands for it.

A machine can be:

- **Your own laptop or desktop**, with the Yard app. See
  [Yard for desktop](../install/desktop.md).
- **A server**, connected with the `yard` command line. See
  [Connect a computer](../install/runner.md).
- **A phone**, with the Yard app. It uploads what it makes and keeps no
  copies.
- **One of Yard's own**, shown as **By Yard**, when Yard offers it.

The `yard` command line still calls a machine a runner: `yard runner up`,
`yard runner status` and so on.

## Where machines are

**Settings → Machines** lists every machine of your organization and the
personal machines of its members: whether each is online, how much space it
has, and what it keeps. See [Machines](machines.md).

To add one, see [Add another computer](another-computer.md).

## Whose a machine is

- **The organization's**: it can keep copies of every project and run work.
  Only organization admins add one, change it or remove it.
- **Personal**: it keeps and runs only what its owner opens on it. Anyone can
  add one, and only its owner changes it.

A project uses only the machines it was given. See
[Access to org resources](../projects/grants.md).

## A project and its machines

- The **home machine** is picked when you make the project, under **Runs on**.
  See [New project and templates](../projects/templates.md).
- Other machines can be allowed, so agents can send commands there for another
  OS, a real screen or a GPU. See
  [Work on another computer](../projects/another-computer.md).

## Run Yard itself

To run all of Yard, not only a machine, on your own server, see
[A server](server.md).
