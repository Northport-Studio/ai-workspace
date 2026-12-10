---
title: History
slug: features/history
description: How a workspace saves every change to git, and how to save by hand, look back and revert.
section: How-to
group: Run a project
order: 11
updated: 2026-12-10
covers:
  - apps/web/src/routes/(app)/*/w/*/history/**
  - apps/web/src/lib/workspace/CommitDiffOverlay.svelte
  - apps/web/src/lib/state/history.svelte.ts
  - apps/web/src/lib/state/offline-edits.ts
  - apps/web/src/lib/canvas/timeline.ts
  - apps/web/src/lib/settings/GeneralTab.svelte
  - packages/shared/ui/app/HistoryList.svelte
  - packages/shared/ui/app/SavePanel.svelte
  - apps/server/src/doc/store.ts
  - apps/server/src/git/ops.ts
---

Everything in a workspace is plain files in a git repository on its computer:
docs and notes as Markdown, uploads as they are, and the layout of each
canvas. Every
change is saved there, so you can always look back and go back.

## Everything is git

The workspace's history covers its docs, its canvases, its notes, its
uploaded files and its groups. Changes made by people and by agents end up in the same history,
each entry with an author and a message.

Repositories are separate. Their code lives on GitHub and in each project's
own branch; see [repositories and git](repositories-and-git.md).

## Saving happens by itself

You never have to save a doc or a canvas. Yard collects your changes and saves them
as one history entry 20 seconds after you stop editing. While changes are
waiting, the Resources header shows an amber **● N unsaved** chip.

## Saving by hand

Click **● N unsaved** to open **Save to history**. It lists what changed. Add
an optional description and press **Save** (or `Enter`). Use this when you
want a named point to come back to, such as "Before the redesign".

Viewers cannot save. While the computer is offline, Save explains that the
changes are kept and can be saved once it is back. The same holds while the
connection lags: the workspace switcher reads **Lagging, read-only** until it
recovers.

## Looking back

**More → History** shows the current entry, for example
"a1b2c3d on main" (on a phone too, **History** is in **More**
menu). Click it to open **Workspace history**: the latest
entries, each with its short id, message and age. Click an entry to see what
it changed, file by file.

## Reverting

Every entry except the current one has **Revert**. Yard asks first, then
puts the workspace back to how it was at that entry. The revert is saved as a
new entry, so nothing in the history is lost, and you can revert the revert.

Viewers cannot revert, and history is not available while the computer is
offline.

## Undo reaches into history

**Undo** on a canvas (`⌘/Ctrl+Z`) first takes back your own steps in this
session. Keep going and it reaches saved entries made by others or by
agents, undoing each as a new entry. A message names what was undone, and
**Redo** puts it back. Typing inside a note has the note's own Undo while the
cursor is in it.

## Changes made while the computer was away {#changes-made-while-the-runner-was-away}

If the computer goes offline while edits are on their way, they are kept, and
the Resources header shows **● N changes waiting for the computer**. When the computer is
back, Yard first saves an entry called "Before changes made while the computer
was away", then applies the edits. A message says how many were applied,
with **Undo** to return to that entry.

## Two changes to one file

When two people or agents change the same file, Yard merges the changes
when it can. When it cannot, the file keeps its current version, the other
is kept aside, and the Resources header and a Needs you row show **N conflicts**. Open it to compare the
versions and keep one, the other, or both.

## Keeping a copy elsewhere

A workspace owner can push every history entry to a GitHub repository, as a
backup or to read it elsewhere. Open **Workspace settings**, choose
**General**, and under **History remote** click **Choose repository**. The list shows the
repositories of your organization's GitHub connection that your own GitHub
account can see; search it, pick one, and click **Save**. Entries go to the
branch `yard/` followed by the workspace's name. Click **Remove** and save
to stop.

If the list is not offered, GitHub is not connected yet: follow the link to
the organization's **Repositories** settings and connect it there (see
[repositories and git](repositories-and-git.md)).

A workspace that was given another git address before repositories were
picked from a list shows it as **Custom remote**. It keeps working, and it
can be removed but not edited.

Deleted and archived work is also kept for a while, as your organization's
[storage](storage.md) settings decide.
