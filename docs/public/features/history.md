---
title: History
slug: features/history
description: Every change to a project's files is saved in git. Look back at a project's commits, see what each changed, and revert a commit, a file or one change, or restore the project.
section: How-to
group: Run a project
order: 11
updated: 2026-12-30
covers:
  - apps/web/src/routes/(app)/\[org\]/\[scope\]/history/**
  - apps/web/src/lib/history/**
  - apps/api/src/v1/history.ts
  - apps/runner/src/doc/store.ts
  - apps/runner/src/git/ops.ts
---

Everything in a project is plain files in a git repository on its machine: docs as Markdown, canvases, uploads as they are. Every change is saved there, so you can always look back and go back.

Repositories are separate. Their code lives on GitHub and in each piece of work's own branch; see [repositories and git](repositories-and-git.md).

## Saving happens by itself

You never have to save a doc or a canvas. Yard collects your changes and saves them as one commit 20 seconds after you stop editing. Changes made by people and by agents end up in the same history, each commit with an author and a message.

## Looking back

Open **History** in the Files sidebar, or pick **Go to history** in the command palette (`⌘/Ctrl+K`). It is at `/<org>/AL/history`, one project at a time; under **All projects** it asks you to pick one.

The list shows the project's commits, newest first, each with its short id, message, author and age. A commit an agent made shows the run it came from: click it to open the [run](runs.md).

Click a commit to see its files, with the lines added and removed. When it changed many files, **Filter files** narrows the list. Click a file to see its diff, one change at a time.

## Reverting and restoring

Each one asks first, and each makes a new commit, so nothing in the history is lost:

| Button | What it does |
| --- | --- |
| **Revert** (on the commit) | Undoes what the commit changed. |
| **Revert file** | Undoes what the commit changed in that one file. Parts changed again since stay as they are. |
| **Revert this change** (on one change of a file) | Undoes that change only; the rest of the commit stays. |
| **Restore project to here** | Puts every file back as it was at that commit. Later changes stay in the history and can be brought back. |

A very long diff shows its first part only, and reverts as a whole file or commit.

On a phone the commits fill the screen; tap one to open it, and **Commits** to go back.

## Two changes to one file

When two people or agents change the same file, Yard merges the changes when it can. When it cannot, the file keeps its current version, the other is kept aside, and you are asked to compare the versions and keep one, the other, or both. See [the Code app](code.md).

Deleted and archived work is also kept for a while, as your organization's [storage](storage.md) settings decide.
