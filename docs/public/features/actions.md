---
title: Actions are part of Automations now
slug: features/actions
description: The Actions mod folded into Automations. Scripts, forms and workflows that run without a chat live in a project's Automations app.
section: How-to
group: Run a project
order: 21
updated: 2026-12-30
covers:
  - mods/actions/mod.json
  - packages/shared/src/mod/fold.ts
  - apps/web/src/lib/automations/**
---

Actions used to be a mod with its own page of scripts, forms and workflows.
It is part of Yard now: actions are automations, and its page opens
**Automations**.

## Where things went

- **Automations** is on the rail. In a project it lists the project's
  automations, with a **Kind** switch for **Workflows**, **Checks** and
  **Heartbeats**, and **Search automations**.
- **New automation** makes one. Automations live in the project's
  `.yard/automations` folder, so agents can write them too.
- An automation not moved over yet is marked **Old**.

See [Automations](automations.md) for how to make, run and change them.

## On the Mods page

Actions is listed under **Part of Yard now** on the
[Mods page](../mods/mods.md). It can't be turned on or off.
