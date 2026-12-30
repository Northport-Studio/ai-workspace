---
title: Docs
slug: features/docs
description: Write a project doc, discuss it in comments, review what an agent changed, and read it on a phone.
section: How-to
group: Plan in docs
order: 30
updated: 2026-12-30
covers:
  - apps/web/src/routes/(app)/\[org\]/\[scope\]/docs/**
  - apps/web/src/lib/library/**
  - apps/web/src/lib/comments/**
  - apps/api/src/v1/docs.ts
  - mods/docs/**
---

## The Docs app {#docs-app}

Open **Docs** in the rail, at `/[org]/[scope]/docs`. The column on the left
has **New doc** (C), a search box, Recent, Starred, Open comments and Drafted by
agents, then the project's docs by folder ("Docs in Shed"), with Templates and
Trash at the foot. In the org-wide scope each project gets its own group. A doc
opens at `/[org]/[scope]/docs/[doc]` and is kept as a file under
`.yard/docs/`, so it also shows up in [Files](files.md).

**Start work** in a doc's header offers **Turn into a plan and items** (an agent
writes a plan to approve, then makes the items) and **Make a prototype** (an
agent makes a prototype from the doc). Both run as an item. The ⋯ menu has
**Rename**, **Share**, **Version history**, **Show in Files**, **View raw** (⌥R), Export (**Export as Markdown**,
**Export as PDF**) and **Move to Trash…**.

## Comments {#comments}

A doc's comments sit in the right column. Select text and pick **Comment** to
start a thread on that passage; passages under discussion are underlined. Use
**Open** and **Resolved** at the top of the column to switch between threads
you are still working on and the ones you have closed.

When you @-mention an agent in a thread, its reply shows the run it came from.
If the agent proposed a change to the passage, the reply shows the change with
**Apply** (editors only) and **See run**.

## Agent changes {#agent-changes}

When an agent edits a doc, the header shows a chip such as
"Claude changed 3 sections". Click it to open **Agent changes**: every edit,
grouped by the run that made it. For each edit you can **Accept** or **Reject**
a proposal, or **Undo** an edit that is already in the doc. **Accept all**
takes every proposal in a run at once, and **See run** opens the chat the run
belongs to.

## On a phone {#phone}

On a phone a doc opens in a reading view: tables are shown as one card per row
so nothing scrolls sideways. Tap **Edit** to change it, and **Read** to go back.
The ⋯ button opens the doc's sheet: Start work, Share, Version history, Show in
Files, Export, Doc settings and Delete. The comment button opens the comments
in a sheet.

## The Docs mod {#mod}

Docs used to be a mod. It is now part of the Docs app and is always on; old
addresses under `/mods/docs` redirect to the doc they named.
