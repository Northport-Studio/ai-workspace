---
title: Monitors are part of Automations now
slug: features/monitors
description: Health checks are part of Automations. Health checks and heartbeats are automations, and status pages are built from them.
section: How-to
group: Run a project
order: 20
updated: 2026-12-31
covers:
  - packages/shared/src/mod/fold.ts
  - apps/web/src/lib/automations/**
  - apps/web/src/routes/(app)/[[]org]/[[]scope]/automations/**
---

Health checks, flows and cron monitors had a Monitors page of their own.
They are part of **Automations** now, and the old page opens it.

## Where things went

- **Health checks and heartbeats**: open **Automations** in a project and
  pick **Health**. It shows how the project is doing, then **Health checks**
  and **Heartbeats**, each with a switch to turn it on or off. A heartbeat's
  ping URL can be copied from there.
- **Flows and cron monitors**: they are automations now. In the list, the
  **Kind** switch shows **Checks** and **Heartbeats** apart from
  **Workflows**. See [Automations](automations.md).
- **Status pages and incidents**: the **Status** tab of Automations. See
  [Status pages and incidents](status-pages.md).

## Old addresses

Old Monitors links open **Automations**. Health checks are part of Yard: they
are not on the [Mods page](../mods/mods.md) and can't be turned off.
