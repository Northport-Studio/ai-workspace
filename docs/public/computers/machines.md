---
title: Machines
slug: computers/machines
description: Settings → Machines lists every computer, server and phone of your organization, what each keeps, and what happens when a disk fills.
section: How-to
group: Connect and configure
order: 2
updated: 2027-01-01
covers:
  - apps/api/src/v1/machines.ts
  - apps/api/src/lib/sync-peers.ts
  - apps/runner/src/sync/**
  - apps/web/src/lib/settings/sections/machines/**
  - packages/shared/src/contract/machines.ts
  - apps/api/drizzle/0173_smart_valeria_richards.sql
  - apps/api/drizzle/0174_crazy_prodigy.sql
---

A machine is a computer, a server or a phone that runs Yard. It keeps copies
of your projects and runs work for them. **Settings → Machines** lists every
machine of your organization, and the personal machines of its members.

## The list

Each row shows:

- the machine's name, and **Primary** if it keeps a copy of the projects;
- its status: **Online**, **Offline**, **Low on space**, **Stopped taking
  copies** or **Waiting to connect**;
- a disk meter, such as "120 GB free of 500 GB";
- what it keeps, which you can change right there.

A phone shows **Upload source** instead: it uploads what it makes and keeps no
copies.

An offline computer you manage shows **Wake** beside its status, here and on
its own page; a project whose machine is offline offers it too. See
[Wake a sleeping computer](#wake).

The line above the list says how many machines keep a copy of every project.
If none does, it says "None keeps a copy yet: set one to Full copy". Set at
least one machine to **Full copy** so your files live somewhere besides the
machine that made them.

Choose **Add a machine** to add one with a one-time code. See
[Add another computer](another-computer.md).

## What each machine keeps {#modes}

| Mode | What it keeps |
| --- | --- |
| **Full copy** | Every project of the organization. |
| **Newest files** | The newest files that fit. Older ones are fetched when you open them. |
| **On demand** | Nothing until a project is opened on it. A copy goes once it has not been opened for a set number of days. |
| **Runner only** | No copies. It only runs work. A phone is always this. |

A machine set to **Full copy** or **Newest files** is a **Primary** machine.

Two things are never cleared to make space: a project's `.yard/` folder (its
docs, sheets and settings), and the projects a machine always keeps.

## One machine {#detail}

Open a machine to see:

- **Whose**: **The organization's** (it can keep copies of every project and
  run work) or **Personal** (it keeps and runs only what its owner opens on it).
- **Disk**: free space, "Reported every 10 minutes while it is online".
- **What it keeps**: the mode.
- **Always keeps**: choose **Keep these projects…** to pick projects that stay
  on it in full and are never cleared to make space.
- **Running work** (machines you manage: the organization's, for admins, and
  your own personal ones):
  - **Hosting**: off, or its domain and whether its DNS record is verified.
    **Set up hosting…** opens the machine's hosting settings; see
    [Hosting](hosting.md).
  - **Agents at once**: how many agents run on it at the same time. **The
    machine's own** uses `RUNNER_AGENT_CONCURRENCY` on the machine (4 unless
    set); a number chosen here takes precedence.
  - **Direct address**: the `https://` address browsers use to reach the
    machine without going through Yard, with its status (**Reachable**,
    **Unreachable**, **Not checked yet**). **Save** keeps it and Yard checks
    it; **Check** checks it again; **Clear** sends browsers through Yard.
  - **Token**: when it was last rotated, and by whom. **Rotate token…** asks
    first: the old token stops working at once. The new token is shown once.
    An online machine takes it by itself; an offline one needs the command
    shown, run on the machine.
- **Remove…**: "It stops running work and keeping copies for the organization.
  The files already on it stay on it."

## Wake a sleeping computer {#wake}

**Wake** sends a Wake-on-LAN signal to an offline computer. Yard cannot reach a
sleeping machine itself, so a machine that is online on the same network sends
it; the message says which ("Sent a wake signal through lee-mbp"). That can be
any of the organization's machines, or one of your own personal ones; another
person's personal machine never sends it for you. The computer must have
Wake-on-LAN turned on in its settings, and it must have run Yard 0.74.0 or
later while it was awake, so Yard knows its network address.

Yard picks the nearest machine: one on the same local network first, then one
on another part of the same network (the same internet address, another
subnet; the signal arrives if the router passes it on). A machine that last
connected from a different internet address is on another network, even when
its local addresses look the same, and is never picked. Yard knows the
internet address only when the server runs behind a trusted proxy
(`TRUST_PROXY`). Without that, runners report their gateway's hardware address: matching gateway and broadcast
addresses identify the same LAN. Different gateways are different networks even if both use 192.168.1.x.
If neither a shared public address nor a shared gateway can be established, Yard refuses to guess a relay.

**Wake** is on the Machines page, on a machine's own page, on the organization
home's **Machines** card, and on a project whose machine is offline.

Yard says why when it cannot wake one:

- a phone cannot be woken;
- a box (a remote machine) starts on its own when a run needs it;
- it is already online;
- Yard has no network address for it yet: start Yard on it once;
- none of the machines you can use is online;
- no machine on its network is online (it names the ones online elsewhere);
- the machines on its network run a Yard too old to send it: update them to
  0.74.0 or later.

Personal computers are woken by their owner; the organization's by its admins.

## When a disk fills {#disk-fills}

These settings are for every machine of the organization. Only admins change
them.

| Setting | Choices |
| --- | --- |
| **On a primary machine** | **Keep the newest** (carry on with the newest files, and warn) or **Stop and warn** (stop taking copies until there is space). |
| **Warn below** | 20, 50 or 100 GB free. 50 GB unless changed. |
| **On-demand copies stay** | 7, 14 or 30 days after a project was last opened on the machine. 14 unless changed. |
| **Phones upload on cellular** | Off: phones wait for Wi-Fi. |

When a machine drops below the warning level, whoever manages it is told once,
until there is space again. In an organization that stops and warns, a primary
machine that is offline for 10 minutes also sends a notification, because its
copies are not kept up to date while it is away.

## Yard Cloud backup {#backup}

**Yard Cloud backup** keeps a copy off your machines, for a set number of days.
Turn it on under **Billing** (**Open Billing**). On a server without billing it
says "Not available on this server".

## How machines stay in step {#peer-sync}

When a file changes on one machine, Yard offers the change to the other
machines that keep the project: the project's home machine, and every
**Primary** machine that always keeps it. Each one fetches what it is missing.

If the same file changed on two machines, both versions are kept. The other
one is saved next to it as `name (conflict from <machine>).ext`, for example
`notes/plan (conflict from laptop).md`. Open both and keep what you want.

## Who manages what

- Organization admins add organization machines, change them, and set the
  disk rules.
- Anyone else can add a personal machine. Only its owner changes it.
- Settings you cannot change are greyed out.

## From the command line

`yard machines list` and `yard machines check` show the same thing; see the
[CLI reference](../reference/cli.md#machines).
