---
title: Search
slug: features/search
description: Find anything in your organization from the palette (⌘K), switch project, run a command, go to a file, a person or an item, and search inside files.
section: How-to
group: Plan in docs
order: 16
updated: 2026-12-30
covers:
  - apps/web/src/lib/commands/palette.svelte.ts
  - apps/web/src/lib/commands/PaletteHost.svelte
  - apps/web/src/lib/search/**
  - apps/web/src/lib/files/QuickOpen.svelte
  - apps/web/src/lib/files/SearchPanel.svelte
  - apps/api/src/v1/object-search.ts
  - apps/api/src/lib/object-search.ts
  - apps/api/src/lib/entities/search.ts
  - packages/shared/src/entity/search.ts
---

One palette finds everything you may open in your organization: items,
docs, files, runs, automations, prototypes, canvases, photos, apps,
repositories, chats and messages, people and agents.

## From anywhere: ⌘K

**⌘K** on a Mac (**Ctrl K** on Windows and Linux) opens the palette; the
search button in the top bar (and on a phone) opens it too. With nothing
typed it shows what you opened lately under **Recent**. Type, and it lists
matching commands and projects first, then objects by title, path or key
(`SHED-41`), grouped by kind. Pick one to open it where its app shows it.

The palette has other modes. Switch with the chips (`Tab` moves between
them), a key, or a prefix typed at the start:

| Mode | Key | Prefix | Finds |
| --- | --- | --- | --- |
| Search | `⌘K` | | Everything |
| **Commands** | `⌘⇧P` | `>` | Commands that can run here, with their keys |
| **Projects** | | | Switch the project in view (`⌘P` opens the sidebar's project menu; with the sidebar hidden, this mode) |
| **Files** | `⌘O` | | Files of the project in view, by name |
| **People** | | `@` | People and agents |
| **Items** | | `#` | Items by title or key |

`Backspace` on an empty field goes back to search. In a terminal, `Ctrl+K`
stays the terminal's.

## Inside files

In the [Files app](files.md), `⌘⇧F` searches the text inside the project's
files, or one of its repositories'. Results come grouped by file with the
words marked; a line opens the file at that line. Files also lists matches
found inside files under its own rows while you filter a folder.

## What you see, and what you don't

Results only show what you may open: objects of projects you can see,
people and agents of your organization, and private things only for the
people they name. A conversation you are not in never shows up, not even as
a count. An agent searching for you gets only what is shared, never your
private things.

`GET /v1/orgs/{org}/search` is the same search for scripts; see the
[API](../api.md).
