---
title: Search
slug: features/search
description: Find anything in a workspace from one place — docs by their text, tasks, cycles, messages, comments, projects, files and calendar entries — and the code of its repositories.
section: How-to
group: Plan in docs
order: 16
updated: 2026-12-07
covers:
  - apps/web/src/lib/search/**
  - apps/api/src/v1/search.ts
  - apps/api/src/lib/search.ts
  - apps/api/src/lib/search-index.ts
  - apps/api/src/lib/entities/search.ts
  - packages/shared/src/entity/search.ts
  - apps/web/src/lib/hotkey-match.ts
  - apps/web/src/lib/palette/palette.svelte.ts
---

One search finds everything in a workspace: what is inside docs, not only their titles, plus tasks, cycles and their goals, messages, comments, projects and their pull requests, uploads and the files sent in messages, and calendar entries.

## From anywhere: ⌘K

**⌘K** on a Mac (**Ctrl K** on Windows and Linux) is search: it opens the palette, and pressing it again closes it. The search icon in the sidebar opens it too. It shows matches from what the page already has at once, then adds the workspace's results as they come in. Its chips, `/` prefixes and keys are in [Everything](everything.md#from-anywhere-k). **Search everything for …** opens [Everything](everything.md) with what you typed.

**⌘J** (**Ctrl J**) is not search: it is **New**, the button at the top of the sidebar. It opens the composer to start a project. See [Hotkeys](../reference/hotkeys.md#workspace).

## Searching on Everything

The Search page is now part of [Everything](everything.md); an old Search link opens it with the same words and kind. Its search looks inside things too, for these kinds:

| Filter | What it finds |
| --- | --- |
| All | Everything below |
| Docs | Docs, by title and text |
| Plan | Tasks, cycles and the goals of a cycle |
| Messages | Chats by name (channels and DMs only for their members), messages and comments |
| Monitors | Flows and cron monitors, by name |
| Projects | Projects (title and spec) and their pull requests |
| Files | Uploads, files sent in messages, and the text of text files up to 1 MB |
| Calendar | Calendar entries you may see |
| Code | The files of the workspace's repositories, searched when you choose it |

Each result shows its kind, the words around the match, who changed it and when. Opening one takes you to it. Its **Linked** panel shows what it links to and what links to it.

Everything's Files chip is the same list, so a file found one way is found the same way the other.

## What you see, and what you don't

Results only show what you may open. Someone else's private calendar entry, a conversation you are not in, and docs kept apart that you cannot open never show up, not even as a count.

A doc you edit can be found within a few seconds of when you stop typing.

## One search for every kind

Everything that search finds is an [entity](entities.md) with a `Title`: the search system keeps one row per entity, and each result opens the page its kind names. ⌘K and Everything ask the same endpoint, `GET /v1/workspaces/{ws}/entities/search` (`q`, `kinds`, `cursor`, `limit`), and `yard search` does too.

While a search is open, its results follow changes as they happen: a project renamed, a monitor that starts failing, a task retitled or deleted.

> **Note**
> `GET /v1/workspaces/{ws}/search` still answers, with the same results, but is deprecated: use `/entities/search`.
