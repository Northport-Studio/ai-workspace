---
title: What a computer is
slug: computers/what-a-computer-is
description: The machines your workspaces, projects and agents run on, the Computers page, who may use each one, and what its states mean.
section: How-to
group: Connect and configure
order: 1
updated: 2026-12-06
covers:
  - "apps/web/src/routes/(app)/[org]/w/[workspace]/computers/+page.svelte"
  - apps/web/src/lib/computers/computers.ts
  - apps/web/src/lib/settings/RunnerTab.svelte
---

A computer is a machine that Yard runs work on. A workspace's files, containers and terminals live on one computer, and its agents run there. A computer can be:

- **A server of your organization**, connected with the `yard` command line. See [Connect a computer](../install/runner.md).
- **Your own laptop or desktop**, with the Yard app. See [Yard for desktop](../install/desktop.md).
- **One of Yard's own**, when Yard offers it.

The `yard` command line still calls a computer a runner: `yard runner up`, `yard runner status` and so on.

## The Computers page

Open **Computers** in the workspace sidebar. It lists the computers you can see, each as a card:

- **Online** or **Offline**.
- Whose it is: **Yours**, another person's, **The organization's**, or **By Yard**.
- **This workspace runs here**, on the workspace's home computer.
- Its size, and whether it has KVM, Docker and a screen.
- **May do**: what it is used for. Workspaces, hosting apps, remote work from this workspace, or nothing yet.
- **Who may use it**.
- **Runs now**: the workspaces on it and what runs in them. Work in workspaces you cannot open is only counted.

**Connect a computer** adds one. **How computers work** opens [Connect a computer](../install/runner.md).

## Who may use a computer

A person's own computer runs only their work, in every organization they are in, unless they share it. When you connect a computer, you choose **Only me**, or to share it with the organization. Only owners and admins can share a machine with the organization.

An organization's computer can be used by everyone in the organization.

## Who may change it

**Settings** on a card is there only for those who manage the computer: organization admins for the organization's computers, and the owner for a personal one. Others see how it is doing and what runs on it, but cannot change it.

The settings include its name, how much work it takes, [hosting](hosting.md), its network, and its token. **Remove computer**, under General, disconnects it and revokes its token. Files on the machine stay. Workspaces on it must move to another computer first.

## A workspace and its computers

Each workspace has one home computer. In workspace settings, **Computers**:

- **Home computer** shows where the workspace lives. Workspace owners can **Move…** it.
- **Also allowed** lists the other computers agents may send commands to, for another OS, a real screen or a GPU.

See [Work on another computer](../projects/another-computer.md).

## Run Yard itself

To run all of Yard, not only a computer, on your own machine, see [A server](server.md).
