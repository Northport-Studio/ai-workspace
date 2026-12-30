---
title: Add another computer
slug: computers/another-computer
description: Add a computer or a server to your organization with a one-time code.
section: How-to
group: Connect and configure
order: 3
updated: 2026-12-30
covers:
  - apps/api/src/v1/machines.ts
  - apps/runner/src/cli/machines.ts
  - apps/web/src/lib/settings/sections/machines/AddMachineDialog.svelte
---

Add a computer or a server with a one-time code. Once it connects, it keeps
your projects and runs work, like any other [machine](machines.md).

## Add a machine

1. Open **Settings → Machines** and choose **Add a machine**.
2. Give it a **Name**: lowercase letters, numbers and dashes. Leave it empty
   to type the name on the machine instead.
3. Add a **Region** if you like, such as `eu-west`.
4. Choose **Make a code**.
5. Yard shows the code, which works once, for 15 minutes. It is not shown
   again. Copy one of these and run it on the machine:
   - **On a computer that has Yard**: `yard machines add <name> --code <code>`.
   - **On a server without Yard yet**: one line that installs `yard` and then
     runs the same command.
   - Or download Yard for desktop and paste the code when it asks.
6. The machine shows up in the list as soon as it connects.

If you are an organization admin, the machine joins the organization: it can
keep copies of every project and run work. If you are not, it is a personal
machine: it keeps and runs only what you open on it, and only you change it.

## Choose what it keeps

Once it is in the list, choose what the machine keeps: **Full copy**, **Newest
files**, **On demand** or **Runner only**. See
[Machines](machines.md#modes) for what each one does, and for what happens
[when a disk fills](machines.md#disk-fills).

## From the command line

`yard machines list` and `yard machines check` show the same thing; see the
[CLI reference](../reference/cli.md#machines).
