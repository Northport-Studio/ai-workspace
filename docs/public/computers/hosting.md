---
title: Hosting
slug: computers/hosting
description: Turn on hosting on one of your machines so it runs your team's apps at their own addresses, and pick where each app runs.
section: How-to
group: Connect and configure
order: 3
updated: 2026-12-30
covers:
  - apps/web/src/lib/apps/AppsList.svelte
  - apps/web/src/lib/apps/deploy.svelte.ts
  - apps/web/src/lib/apps/DeployPanel.svelte
  - apps/web/src/lib/apps/MoveDialog.svelte
  - apps/runner/src/cli/hosting.ts
  - apps/web/src/lib/settings/sections/machines/HostingDialog.svelte
---

Hosting lets one of your machines run your team's apps, each at its own web address. Hosting is a setting of a machine, not of a project. Yard's own machines never run your apps: they run on a machine of yours.

What an app is and how to set one up is in [Apps](../features/apps.md). The machines themselves are in [Machines](machines.md).

## Turn it on

Open **Settings → Machines**, pick the machine and choose **Set up hosting…** (**Hosting settings…** once it is on). The dialog has:

- **Serve apps**: turns hosting on or off.
- **Domain**: the machine's own domain; each app gets a name under it. Its DNS records are listed with **Check DNS**.
- **TLS**: how the certificate is made.
- **Most apps at once**: empty for no limit.
- **Free subdomain**: a name under Yard's edge domain, and **How the edge reaches it**: a tunnel (no open port) or a proxy to its address.
- **Takes workspaces**: off for a machine that only hosts apps.

**Save** applies it. You need to manage the machine: an admin for the organization's machines, the owner for a personal one.

The machine needs Docker. The domain records, TLS choices, the limit on apps and the live state are in [Apps](../features/apps.md#turn-on-hosting).

## Pick where an app runs

When you press **Deploy demo** on the **Apps** page, **Runs on** in the panel that opens lists the organization's machines. Only a machine that is online with hosting on can be picked; the others show "offline" or "hosting off". A machine that sleeps, such as a laptop, says "stops when the machine sleeps".

With no machine at all, the panel says: "No runner yet. Connect one and turn its hosting on in Settings."

To put a running app on another machine, select it and press **Move…**. When no other machine hosts apps, the dialog says so: "Turn on hosting on another runner in Settings first."

A personal machine runs apps only for projects on it, or made by its owner.

## On the machine

Some settings stay on the machine itself: where the proxy listens, certificate files, the Let's Encrypt email, the DNS token file. Set them in a terminal on the machine:

```sh
yard runner hosting status
yard runner hosting doctor
yard runner hosting set --acme-email ops@example.com
yard runner service restart
```

`yard runner hosting doctor` checks DNS, Docker, the ports and the tunnel, and says what is wrong. All commands and flags are in [the CLI reference](../reference/cli.md#hosting). Behind Coolify or another proxy, see [Connect a machine](../install/runner.md#hosting).
