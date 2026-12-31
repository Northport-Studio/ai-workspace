---
title: Run on a remote box
slug: computers/remote-box
description: Connect a server you rent or keep in a rack, drive it with the yard CLI over SSH, and let it host your team's apps.
section: How-to
group: Connect and configure
order: 4
updated: 2026-12-31
covers:
  - apps/runner/src/cli/machines.ts
  - apps/runner/src/cli/hosting.ts
  - apps/web/src/lib/settings/sections/machines/AddMachineDialog.svelte
---

A remote box is a computer you reach over the network rather than sit at: a
rented server, a spare desktop in a cupboard, a cloud VM. To Yard it is a
[machine](machines.md) like any other. It keeps copies of your projects, runs
your project's work and agents' commands, and can serve your team's apps.

This page goes through the three steps: connect the box, use `yard` on it,
and turn on hosting.

## Before you start

- A Linux or macOS box you can reach with SSH, with Docker installed. The
  sizes that work well are in [Install Yard on a machine](../install/runner.md#requirements).
- An admin of your organization, to make the code that adds the box.
- For hosting only: a domain you can add DNS records to, or Yard's free
  subdomain.

## Connect the box {#connect}

There is no browser on a box, so add it with a one-time code.

1. In Yard, open **Settings → Machines** and choose **Add a machine**.
2. Name it (lowercase letters, numbers and dashes, such as `render-01`) and
   choose **Make a code**. The code works once, for 15 minutes. The dialog
   shows the commands with **Copy**; **On a server without Yard yet** is the
   one for a new box.
3. On the box, over SSH, run them:

```sh
curl -fsSL https://api.useyard.app/install.sh | sh
yard machines add render-01 --code <code>
```

`yard machines add` registers the box and starts it with `yard runner up`.
Add `--region eu-west` to say where it is, or `--host <name>` for the name
other machines reach it by. For a self-hosted Yard add
`--server yard.example.com`.

The box shows in **Settings → Machines** once it is online. Choose what it
keeps there: a server that only runs work is best as **Runner only**, one
that should hold every project as **Full copy**. The modes are in
[What each machine keeps](machines.md#modes).

To keep Yard running after you log out and after a reboot, install it as a
service:

```sh
yard runner service install
yard runner service status
```

More on the service, and on running it as its own account, is in
[Install Yard on a machine](../install/runner.md#dedicated-account).

## Use yard on the box {#cli}

`yard machines add` gives the box a token to run work with; it does not sign
the terminal in as you. To use `yard`
commands as yourself from its terminal, sign in with a personal key from
**Settings → API keys**:

```sh
echo "$KEY" | yard login --with-key
yard status
```

Then the box works like your own terminal. Some commands that are handy
there:

| Command | What it does |
| --- | --- |
| `yard machines list` | Every machine, what it keeps and its free space. |
| `yard machines check render-01` | What is wrong with the box, if anything: offline, low on space, no longer taking copies. Exits 1 when something is wrong. |
| `yard runner service logs -f` | Follow the box's log. |
| `yard secrets set <NAME> --project <id>` | Set a project secret from the box. The value is read from standard input, never from the command line. See [Secrets](../reference/cli.md#secrets). |

From your own computer you can also send a single command to the box and
watch its output:

```sh
yard run --on render-01 -- bun test
```

The exit code is the command's. The flags, and what happens when the box is
asleep, are in [Run a command elsewhere](../reference/cli.md#run).

## Host apps on the box {#hosting}

A box with a public address is a good place for your team's apps. In
**Settings → Machines**, pick the box and choose **Set up hosting…**. Give
it a domain, or take the free subdomain, and choose how the certificate is
made. What each field means is in [Hosting](hosting.md).

On the box, check the setup:

```sh
yard runner hosting status
yard runner hosting doctor
```

The doctor says which DNS record, port or certificate is missing. After you
change hosting settings on the box itself, restart it with
`yard runner service restart`. The full command list is in
[`yard runner hosting`](../reference/cli.md#hosting); setups behind Coolify or
Traefik are in [Install Yard on a machine](../install/runner.md#behind-coolify).

## When the disk fills {#disk}

A box that keeps many projects can run low on space. When it drops below the
organization's warning level (50 GB free unless an admin changed it), whoever
manages it is told; whether it then keeps the newest files or stops taking
copies is set in [When a disk fills](machines.md#disk-fills).

## Remove the box

In **Settings → Machines**, pick it and remove it. On the box, run
`yard runner service uninstall` to stop Yard there.
