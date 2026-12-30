---
title: Monitors are part of Automations now
slug: features/monitors
description: The Health checks mod folded into Automations. Health checks and heartbeats are automations, and status pages are built from them.
section: How-to
group: Run a project
order: 20
updated: 2026-12-30
covers:
  - mods/health-checks/mod.json
  - packages/shared/src/mod/fold.ts
  - apps/web/src/lib/automations/**
  - apps/web/src/routes/(app)/[[]org]/[[]scope]/automations/**
---

Health checks used to be a mod with a Monitors page for checks, flows and
cron monitors. It is part of Yard now: its page opens **Automations**.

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

## On the Mods page

Health checks is listed under **Part of Yard now** on the
[Mods page](../mods/mods.md). It can't be turned on or off.
