---
title: Search
slug: features/search
description: Find anything in a workspace from one place — docs by their text, tasks, cycles, messages, comments, projects, files and calendar entries — and the code of its repositories.
section: How-to
group: Plan in docs
order: 16
updated: 2026-12-04
covers:
  - apps/web/src/routes/(app)/[[]org]/w/[[]workspace]/search/**
  - apps/web/src/lib/search/**
  - apps/api/src/v1/search.ts
  - apps/api/src/lib/search.ts
  - apps/api/src/lib/search-index.ts
---

One search finds everything in a workspace: what is inside docs, not only their titles, plus tasks, cycles and their goals, messages, comments, projects and their pull requests, uploads and the files sent in messages, and calendar entries.

## From anywhere: Ctrl K

**Ctrl K** (⌘K on a Mac) opens the palette. It shows matches from what the page already has at once, then adds the workspace's results as they come in. **Ctrl Enter** opens the full **Search** page with what you typed.

## The Search page

**Search** in the sidebar opens the page. The filters above the results narrow it to one kind:

| Filter | What it finds |
| --- | --- |
| All | Everything below |
| Docs | Docs, by title and text |
| Plan | Tasks, cycles and the goals of a cycle |
| Messages | Messages and comments |
| Projects | Projects (title and spec) and their pull requests |
| Files | Uploads, files sent in messages, and the text of text files up to 1 MB |
| Calendar | Calendar entries you may see |
| Code | The files of the workspace's repositories, searched when you choose it |

Each result shows its kind, the words around the match, who changed it and when. Opening one takes you to it. Its **Linked** panel shows what it links to and what links to it.

**Files** is the same list with the Files filter on, so a file found in one is found the same way in the other.

## What you see, and what you don't

Results only show what you may open. Someone else's private calendar entry, a conversation you are not in, and docs kept apart that you cannot open never show up, not even as a count.

A doc you edit can be found within a few seconds of when you stop typing.
