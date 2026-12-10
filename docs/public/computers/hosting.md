---
title: Hosting
slug: computers/hosting
description: Turn on hosting on one of your computers so it runs your team's apps at their own addresses, and pick it for a workspace.
section: How-to
group: Connect and configure
order: 3
updated: 2026-12-07
covers:
  - apps/web/src/lib/runners/RunnerHostingSettings.svelte
  - apps/server/src/cli/hosting.ts
---

Hosting lets one of your computers run your team's apps, each at its own web address. Hosting is a setting of a computer, not of a workspace. Yard's own computers never run your apps: they run on a computer of yours.

What an app is and how to set one up is in [Apps](../features/apps.md).

## Turn it on

You need to manage the computer: an organization admin for the organization's computers, or the owner of a personal one.

1. Open **Computers** in the workspace sidebar, and press **Settings** on the computer.
2. Open the **Hosting** tab and switch on **Turn hosting on**. The computer needs Docker.
3. Give it an address for the apps: a domain of your own, which you **Verify** with a DNS record, or a free subdomain on yrd.sh, which needs no domain.
4. Press **Save hosting**.

**Add a domain** gives the computer more domains. Switching off **Use for workspaces** makes a computer that only hosts apps and gets no workspaces.

The domain records, TLS choices, the limit on apps and the live state are in [Apps](../features/apps.md#turn-on-hosting).

## Pick it for a workspace

On the workspace's **Apps** page, **Hosted on** shows which computer runs its apps, and lets you pick another. Without a choice, the apps run on the workspace's own computer if it hosts, or else on another of the organization's computers that hosts.

When no computer hosts, the page says: "No computer hosts this workspace's apps yet. Turn on Hosting on one of your computers and give it a domain."

A personal computer runs apps only for workspaces on it, or made by its owner.

## On the machine

Some settings stay on the machine itself: where the proxy listens, certificate files, the Let's Encrypt email, the DNS token file. Set them in a terminal on the machine:

```sh
yard runner hosting status
yard runner hosting doctor
yard runner hosting set --acme-email ops@example.com
yard runner service restart
```

`yard runner hosting doctor` checks DNS, Docker, the ports and the tunnel, and says what is wrong. All commands and flags are in [the CLI reference](../reference/cli.md#hosting). Behind Coolify or another proxy, see [Connect a computer](../install/runner.md#hosting).
