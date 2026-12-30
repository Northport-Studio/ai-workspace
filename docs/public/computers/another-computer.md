---
title: Add another computer
slug: computers/another-computer
description: Add a machine to your organization with a one-time code, choose what each machine keeps, and what happens when one runs low on space.
section: How-to
group: Connect and configure
order: 2
updated: 2026-12-30
covers:
  - apps/api/src/v1/machines.ts
  - apps/runner/src/cli/machines.ts
  - apps/runner/src/sync/policy.ts
---

**Settings → Machines** lists every computer in your organization, and the
personal computers of its members: whether each is online, how much space it
has, and what it keeps.

## Add a machine

1. Open **Settings → Machines** and choose **Add a machine**.
2. Give it a name, and a region if you like.
3. Yard shows a code that works once, for 15 minutes, and two commands:
   - On a computer that already has `yard`: `yard machines add <name> --code <code>`.
   - On a fresh server: one line that installs `yard` and then runs the same command.
4. The machine shows up in the list as soon as it connects.

A code made by an organization admin adds a machine for the whole
organization. A code made by anyone else adds a personal machine, which only
they manage.

## What each machine keeps

| Mode | What it keeps |
| --- | --- |
| **Full copy** | Every project of the organization. |
| **Newest files** | The newest files of each project, as far as its free space allows, keeping some space free. |
| **On demand** | Only the projects opened on it, for a set number of days after they were last opened. |
| **Runner only** | No copies: it only runs work. Phones are always this, and upload what they make. |

Choose **Keep these projects** on a machine to always keep some projects in
full, whatever its mode.

## When a machine runs low on space

Each machine reports its free space every 10 minutes. Below the organization's
warning level (50 GB unless changed), the people who manage it get one
notification, which goes away again once there is space. The organization
chooses what then happens on the primary machine:

- **Keep the newest**: it carries on, keeping the newest files, and warns.
- **Stop and warn**: it stops taking new copies until there is space.

A primary machine of an organization that stops and warns also sends a
notification when it has been offline for 10 minutes.

## From the command line

`yard machines list` and `yard machines check` show the same thing; see the
[CLI reference](../reference/cli.md#machines).
