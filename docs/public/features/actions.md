---
title: Actions are part of Automations now
slug: features/actions
description: Actions are automations now. Scripts, forms and workflows that run without a chat live in a project's Automations app.
section: How-to
group: Run a project
order: 21
updated: 2026-12-31
covers:
  - packages/shared/src/mod/fold.ts
  - apps/web/src/lib/automations/**
---

Actions had a page of their own for scripts, forms and workflows. They are
part of **Automations** now, and the old page opens it.

## Where things went

- **Automations** is on the rail. In a project it lists the project's
  automations, with a **Kind** switch for **Workflows**, **Checks** and
  **Heartbeats**, and **Search automations**.
- **New automation** makes one. Automations live in the project's
  `.yard/automations` folder, so agents can write them too.
- An automation not moved over yet is marked **Old**.

See [Automations](automations.md) for how to make, run and change them.

## Old addresses

Old Actions links open **Automations**. Automations are part of Yard: they
are not on the [Mods page](../mods/mods.md) and can't be turned off.
